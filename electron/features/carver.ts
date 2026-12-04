/**
 * C# source (C# 5, compiled by Add-Type in the elevated process) for the two
 * deeper recovery methods, alongside ntfsRecover.ts:
 *
 *  - Carver: signature-based recovery ("file carving", as in PhotoRec and
 *    Windows File Recovery's signature mode). Reads the volume's free
 *    clusters (or the whole volume when no allocation bitmap is available,
 *    e.g. some FAT/exFAT cards), checks each cluster start for a known file
 *    header, then works out the file's length from its own structure (JPEG
 *    segments, PNG chunks, ZIP end record, MP4 boxes, RIFF size, ...).
 *    Works after the file table entry is gone, after a quick format, and on
 *    FAT/exFAT drives. Output: offset<TAB>length<TAB>ext<TAB>category<TAB>chance<TAB>takenFiletime
 *
 *  - ShadowFind: lists files that exist in Windows restore-point snapshots
 *    (Volume Shadow Copies) of a volume but are gone from it now.
 *    Output: snapshotIndex<TAB>size<TAB>filetime<TAB>relativePath
 *
 * Both write results as they go (so the app can show them live), report
 * progress to a small file, and stop when a stop file appears. The source
 * volume is only ever opened for reading.
 */
export const CARVER_SOURCE = String.raw`
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Clearwise {

public class RawVolume : IDisposable {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] inBuf, int inLen, byte[] outBuf, int outLen, out int ret, IntPtr ov);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool GetDiskFreeSpace(string root, out uint spc, out uint bps, out uint free, out uint total);

  public SafeFileHandle Handle;
  FileStream stream;
  public long ClusterSize;
  public long TotalClusters;
  public long Length;
  public int Sector = 512;
  public byte[] Bitmap;   // 1 = cluster in use; null = unknown
  public bool IsNtfs;

  public RawVolume(string vol) {
    // A disk image file (used by the tests): read it like a non-NTFS volume.
    if (vol.Length > 3 && File.Exists(vol)) {
      stream = new FileStream(vol, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
      Handle = stream.SafeFileHandle;
      ClusterSize = 4096; Length = stream.Length; TotalClusters = Length / ClusterSize; IsNtfs = false;
      return;
    }
    string v = vol.TrimEnd('\\');
    Handle = CreateFile("\\\\.\\" + v, 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
    if (Handle.IsInvalid) throw new Exception("Cannot open " + v + " for reading (error " + Marshal.GetLastWin32Error() + ").");
    stream = new FileStream(Handle, FileAccess.Read, 1, false);
    uint spc, bps, fr, tot;
    if (!GetDiskFreeSpace(v + "\\", out spc, out bps, out fr, out tot)) throw new Exception("Cannot read the layout of " + v + ".");
    Sector = (int)bps;
    ClusterSize = (long)spc * bps;
    // Length of the volume in bytes (IOCTL_DISK_GET_LENGTH_INFO).
    byte[] lenBuf = new byte[8]; int ret;
    if (DeviceIoControl(Handle, 0x0007405C, null, 0, lenBuf, 8, out ret, IntPtr.Zero)) Length = BitConverter.ToInt64(lenBuf, 0);
    else Length = (long)tot * ClusterSize;
    TotalClusters = Length / ClusterSize;
    byte[] vd = new byte[128];
    IsNtfs = DeviceIoControl(Handle, 0x00090064, null, 0, vd, vd.Length, out ret, IntPtr.Zero);
    // FAT/exFAT bitmaps count from the data area, not the volume start: only NTFS maps line up.
    if (IsNtfs) LoadBitmap();
  }

  void LoadBitmap() {
    int size = (int)Math.Min(int.MaxValue - 64, TotalClusters / 8 + 64);
    byte[] outBuf = new byte[size + 16];
    int ret;
    if (!DeviceIoControl(Handle, 0x0009006F, new byte[8], 8, outBuf, outBuf.Length, out ret, IntPtr.Zero) || ret <= 16) { Bitmap = null; return; }
    long startLcn = BitConverter.ToInt64(outBuf, 0);
    Bitmap = new byte[ret - 16];
    Buffer.BlockCopy(outBuf, 16, Bitmap, 0, Bitmap.Length);
    if (startLcn != 0) Bitmap = null;
  }

  public bool Used(long cluster) {
    if (Bitmap == null) return false;
    long i = cluster >> 3;
    if (i < 0 || i >= Bitmap.Length) return true;
    return (Bitmap[i] & (1 << (int)(cluster & 7))) != 0;
  }

  // Aligned raw read; returns bytes actually read.
  public int ReadRaw(long offset, byte[] buf, int len) {
    stream.Position = offset;
    int got = 0;
    while (got < len) {
      int n;
      try { n = stream.Read(buf, got, len - got); } catch (IOException) { break; }
      if (n <= 0) break;
      got += n;
    }
    return got;
  }

  // Small block cache for the random reads that work out a file's length.
  const int BLOCK = 1 << 20;
  long[] cacheKey = new long[8];
  byte[][] cacheData = new byte[8][];
  int cacheNext;
  public int ByteAt(long pos) {
    if (pos < 0 || pos >= Length) return -1;
    long key = pos / BLOCK;
    for (int i = 0; i < 8; i++) if (cacheData[i] != null && cacheKey[i] == key) return cacheData[i][pos - key * BLOCK];
    byte[] b = new byte[BLOCK];
    int got = ReadRaw(key * BLOCK, b, BLOCK);
    if (got <= 0) return -1;
    cacheKey[cacheNext] = key; cacheData[cacheNext] = b; cacheNext = (cacheNext + 1) % 8;
    return pos - key * BLOCK < got ? b[pos - key * BLOCK] : -1;
  }
  public byte[] Peek(long pos, int len) {
    byte[] r = new byte[len];
    for (int i = 0; i < len; i++) { int v = ByteAt(pos + i); if (v < 0) return null; r[i] = (byte)v; }
    return r;
  }
  public uint BE32(long p) { byte[] b = Peek(p, 4); return b == null ? 0 : (uint)((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]); }
  public uint LE32(long p) { byte[] b = Peek(p, 4); return b == null ? 0 : (uint)(b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)); }
  public ulong BE64(long p) { return ((ulong)BE32(p) << 32) | BE32(p + 4); }
  public ulong LE64(long p) { return LE32(p) | ((ulong)LE32(p + 4) << 32); }

  public void Dispose() { stream.Dispose(); }
}

public static class Carver {
  // Category codes: 0 pictures, 1 videos, 2 documents, 3 music, 4 archives.
  const long MB = 1024 * 1024;

  static bool Stopped(string stop) { return stop != null && File.Exists(stop); }

  public static long Scan(string vol, string outPath, string progressPath, string stopPath) {
    return Scan(vol, outPath, progressPath, stopPath, null, 0, 0);
  }

  // cats: category codes to keep (empty = all). since/until (FILETIME, 0 = open) apply to photos'
  // camera dates; files without a date are kept and shown as "date unknown".
  public static long Scan(string vol, string outPath, string progressPath, string stopPath, int[] cats, long since, long until) {
    HashSet<int> keep = cats != null && cats.Length > 0 ? new HashSet<int>(cats) : null;
    long found = 0;
    using (RawVolume v = new RawVolume(vol))
    using (StreamWriter w = new StreamWriter(outPath, true, new UTF8Encoding(false))) {
      // NTFS: files start on cluster boundaries and the bitmap says which are free.
      // Other file systems: check every sector of the whole volume.
      long cs = v.IsNtfs ? v.ClusterSize : v.Sector;
      long totalUnits = v.Length / cs;
      int chunkUnits = (int)Math.Max(1, (16 * MB) / cs);
      byte[] chunk = new byte[chunkUnits * cs];
      long c = 0;
      long lastReport = -1;
      while (c < totalUnits) {
        if (Stopped(stopPath)) break;
        // Skip clusters in use: deleted files live in free space.
        if (v.IsNtfs && v.Used(c)) { c++; continue; }
        int n = (int)Math.Min(chunkUnits, totalUnits - c);
        int got = v.ReadRaw(c * cs, chunk, (int)(n * cs));
        if (got <= 0) { c += n; continue; }
        long next = c + n;
        for (int i = 0; i < n && (long)i * cs + 16 <= got; i++) {
          long cl = c + i;
          if (v.IsNtfs && v.Used(cl)) continue;
          int o = (int)(i * cs);
          string ext; int cat;
          if (!Header(chunk, o, out ext, out cat)) continue;
          // ZIP and MP4 hits can turn out to be documents, photos or audio: decide after Length.
          if (keep != null && ext != "zip" && ext != "mp4" && !keep.Contains(cat)) continue;
          long off = cl * cs;
          long len = Length(v, off, ref ext, ref cat);
          if (len < 1024) continue;   // smaller hits are almost always noise
          if (keep != null && !keep.Contains(cat)) continue;
          long taken = cat == 0 && ext == "jpg" ? ExifDate(v, off) : 0;
          if (taken > 0 && ((since > 0 && taken < since) || (until > 0 && taken > until))) continue;
          long last = (off + len - 1) / cs;
          int chance = 0;
          if (v.IsNtfs) {
            // Every cluster the file covers still free = good; some reused = partial.
            long used = 0, step = Math.Max(1, (last - cl) / 512);
            for (long k = cl; k <= last; k += step) if (v.Used(k)) used++;
            chance = used == 0 ? 0 : 1;
          }
          w.Write(off); w.Write('\t'); w.Write(len); w.Write('\t'); w.Write(ext); w.Write('\t'); w.Write(cat); w.Write('\t'); w.Write(chance); w.Write('\t'); w.Write(taken); w.Write('\n');
          found++;
          if (found % 20 == 0) w.Flush();
          // Continue after this file.
          long after = last + 1;
          if (after > cl && after < next) { i = (int)(after - c) - 1; }
          else if (after >= next) { next = after; break; }
        }
        c = next;
        if (c - lastReport > 2000 || c >= totalUnits) {
          lastReport = c;
          w.Flush();
          try { File.WriteAllText(progressPath, "carve " + c + " " + totalUnits + " " + found); } catch { }
        }
      }
      w.Flush();
    }
    return found;
  }

  static bool Eq(byte[] b, int o, params int[] sig) {
    for (int i = 0; i < sig.Length; i++) if (b[o + i] != sig[i]) return false;
    return true;
  }

  static bool Header(byte[] b, int o, out string ext, out int cat) {
    ext = null; cat = -1;
    switch (b[o]) {
      case 0xFF:
        if (b[o + 1] == 0xD8 && b[o + 2] == 0xFF && (b[o + 3] >= 0xDB)) { ext = "jpg"; cat = 0; return true; }
        if (b[o + 1] == 0xFB || b[o + 1] == 0xF3 || b[o + 1] == 0xFA) { ext = "mp3"; cat = 3; return false; } // bare MP3 frames: too noisy
        break;
      case 0x89: if (Eq(b, o, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) { ext = "png"; cat = 0; return true; } break;
      case 0x47: if (Eq(b, o, 0x47, 0x49, 0x46, 0x38) && (b[o + 4] == 0x37 || b[o + 4] == 0x39) && b[o + 5] == 0x61) { ext = "gif"; cat = 0; return true; } break;
      case 0x42: if (b[o + 1] == 0x4D && b[o + 6] == 0 && b[o + 7] == 0 && b[o + 8] == 0 && b[o + 9] == 0) { ext = "bmp"; cat = 0; return true; } break;
      case 0x25: if (Eq(b, o, 0x25, 0x50, 0x44, 0x46, 0x2D)) { ext = "pdf"; cat = 2; return true; } break;
      case 0x50: if (Eq(b, o, 0x50, 0x4B, 0x03, 0x04)) { ext = "zip"; cat = 4; return true; } break;
      case 0x37: if (Eq(b, o, 0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C)) { ext = "7z"; cat = 4; return true; } break;
      case 0x52: if (Eq(b, o, 0x52, 0x49, 0x46, 0x46)) {
          if (Eq(b, o + 8, 0x57, 0x41, 0x56, 0x45)) { ext = "wav"; cat = 3; return true; }
          if (Eq(b, o + 8, 0x41, 0x56, 0x49, 0x20)) { ext = "avi"; cat = 1; return true; }
          if (Eq(b, o + 8, 0x57, 0x45, 0x42, 0x50)) { ext = "webp"; cat = 0; return true; }
        }
        break;
      case 0x49: if (Eq(b, o, 0x49, 0x44, 0x33) && b[o + 3] <= 4) { ext = "mp3"; cat = 3; return true; } break;
      case 0x1A: if (Eq(b, o, 0x1A, 0x45, 0xDF, 0xA3)) { ext = "mkv"; cat = 1; return true; } break;
      case 0x00: if (Eq(b, o + 4, 0x66, 0x74, 0x79, 0x70)) { ext = "mp4"; cat = 1; return true; } break;
    }
    return false;
  }

  static long Length(RawVolume v, long off, ref string ext, ref int cat) {
    try {
      switch (ext) {
        case "jpg": return Jpeg(v, off);
        case "png": return Png(v, off);
        case "gif": { long hit = Find(v, off + 13, new byte[] { 0x00, 0x3B }, 40 * MB); return hit < 0 ? 0 : hit + 2 - off; }
        case "bmp": { long s = v.LE32(off + 2); uint hdr = v.LE32(off + 14); return (hdr == 12 || hdr == 40 || hdr == 56 || hdr == 108 || hdr == 124) && s > 54 && s < 500 * MB ? s : 0; }
        case "pdf": return Pdf(v, off);
        case "zip": return Zip(v, off, ref ext, ref cat);
        case "7z": { ulong a = v.LE64(off + 12), b = v.LE64(off + 20); ulong t = 32 + a + b; return a > 0 && t < (ulong)(8L * 1024 * MB) ? (long)t : 0; }
        case "wav": case "avi": case "webp": { long s = (long)v.LE32(off + 4) + 8; return s > 12 && s < 8L * 1024 * MB ? s : 0; }
        case "mp3": return Mp3(v, off);
        case "mkv": return Mkv(v, off);
        case "mp4": return Mp4(v, off, ref ext, ref cat);
      }
    } catch { }
    return 0;
  }

  static long Jpeg(RawVolume v, long off) {
    long p = off + 2, cap = off + 80 * MB;
    while (p < cap) {
      if (v.ByteAt(p) != 0xFF) return 0;
      int m = v.ByteAt(p + 1);
      if (m == 0xFF) { p++; continue; }
      if (m == 0xD9) return p + 2 - off;
      if ((m >= 0xD0 && m <= 0xD7) || m == 0x01) { p += 2; continue; }
      int len = (v.ByteAt(p + 2) << 8) | v.ByteAt(p + 3);
      if (len < 2) return 0;
      p += 2 + len;
      if (m == 0xDA) {
        // Entropy-coded data: runs until the next marker that is not stuffing or a restart.
        while (p < cap) {
          int x = v.ByteAt(p);
          if (x < 0) return 0;
          if (x == 0xFF) {
            int y = v.ByteAt(p + 1);
            if (y == 0x00 || (y >= 0xD0 && y <= 0xD7) || y == 0xFF) { p += (y == 0xFF ? 1 : 2); continue; }
            break;
          }
          p++;
        }
      }
    }
    return 0;
  }

  static long Png(RawVolume v, long off) {
    long p = off + 8, cap = off + 200 * MB;
    while (p < cap) {
      uint len = v.BE32(p);
      byte[] t = v.Peek(p + 4, 4);
      if (t == null || len > 100 * MB) return 0;
      for (int i = 0; i < 4; i++) if (!((t[i] >= 'A' && t[i] <= 'Z') || (t[i] >= 'a' && t[i] <= 'z'))) return 0;
      p += 12 + len;
      if (t[0] == 'I' && t[1] == 'E' && t[2] == 'N' && t[3] == 'D') return p - off;
    }
    return 0;
  }

  static long Pdf(RawVolume v, long off) {
    byte[] eof = Encoding.ASCII.GetBytes("%%EOF");
    long cap = off + 300 * MB, last = 0, p = off + 5;
    while (p < cap) {
      long hit = Find(v, p, eof, last == 0 ? cap - p : Math.Min(cap - p, 2 * MB));
      if (hit < 0) break;
      last = hit + 5;
      p = last;
    }
    if (last == 0) return 0;
    int c = v.ByteAt(last); if (c == '\r') { last++; c = v.ByteAt(last); } if (c == '\n') last++;
    return last - off;
  }

  // Absolute position of sig within [start, start+max), or -1.
  static long Find(RawVolume v, long start, byte[] sig, long max) {
    long end = start + max;
    for (long p = start; p < end; p++) {
      int x = v.ByteAt(p);
      if (x < 0) return -1;
      if (x != sig[0]) continue;
      bool ok = true;
      for (int i = 1; i < sig.Length && ok; i++) ok = v.ByteAt(p + i) == sig[i];
      if (ok) return p;
    }
    return -1;
  }

  static long Zip(RawVolume v, long off, ref string ext, ref int cat) {
    // Office files are ZIPs: tell them apart by the names inside.
    byte[] head = v.Peek(off, 4096);
    if (head != null) {
      string s = Encoding.ASCII.GetString(head);
      if (s.Contains("word/")) { ext = "docx"; cat = 2; }
      else if (s.Contains("xl/")) { ext = "xlsx"; cat = 2; }
      else if (s.Contains("ppt/")) { ext = "pptx"; cat = 2; }
      else if (s.Contains("[Content_Types].xml")) { ext = "docx"; cat = 2; }
    }
    long hit = Find(v, off + 30, new byte[] { 0x50, 0x4B, 0x05, 0x06 }, 1024 * MB);
    if (hit < 0) return 0;
    int commentLen = v.ByteAt(hit + 20) | (v.ByteAt(hit + 21) << 8);
    return hit + 22 + commentLen - off;
  }

  static readonly int[,] Mp3Rates = {
    { 0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0 },   // MPEG-1 Layer III
    { 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0 } };     // MPEG-2/2.5 Layer III
  static readonly int[,] Mp3Freq = { { 44100, 48000, 32000 }, { 22050, 24000, 16000 }, { 11025, 12000, 8000 } };

  static long Mp3(RawVolume v, long off) {
    byte[] h = v.Peek(off, 10);
    long size = ((h[6] & 0x7F) << 21) | ((h[7] & 0x7F) << 14) | ((h[8] & 0x7F) << 7) | (h[9] & 0x7F);
    long p = off + 10 + size + ((h[5] & 0x10) != 0 ? 10 : 0);
    long frames = 0, cap = off + 500 * MB;
    while (p < cap) {
      int b0 = v.ByteAt(p), b1 = v.ByteAt(p + 1), b2 = v.ByteAt(p + 2);
      if (b0 != 0xFF || (b1 & 0xE0) != 0xE0) break;
      int ver = (b1 >> 3) & 3;      // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
      int layer = (b1 >> 1) & 3;    // 1 = Layer III
      if (layer != 1 || ver == 1) break;
      int br = (b2 >> 4) & 0xF, sr = (b2 >> 2) & 3, pad = (b2 >> 1) & 1;
      if (br == 0 || br == 15 || sr == 3) break;
      int rate = Mp3Rates[ver == 3 ? 0 : 1, br] * 1000;
      int freq = Mp3Freq[ver == 3 ? 0 : ver == 2 ? 1 : 2, sr];
      int len = (ver == 3 ? 144 : 72) * rate / freq + pad;
      if (len < 24) break;
      p += len; frames++;
    }
    if (frames < 20) return 0;
    byte[] tag = v.Peek(p, 3);
    if (tag != null && tag[0] == 'T' && tag[1] == 'A' && tag[2] == 'G') p += 128;
    return p - off;
  }

  // EBML variable-length integer: value and its length in bytes.
  static long Vint(RawVolume v, long p, out int len) {
    int first = v.ByteAt(p);
    len = 0;
    if (first <= 0) return -1;
    int mask = 0x80;
    len = 1;
    while (len <= 8 && (first & mask) == 0) { mask >>= 1; len++; }
    if (len > 8) return -1;
    long val = first & (mask - 1);
    bool allOnes = val == mask - 1;
    for (int i = 1; i < len; i++) { int b = v.ByteAt(p + i); val = val * 256 + (b & 0xFF); if (b != 0xFF) allOnes = false; }
    return allOnes ? -2 : val;
  }

  static long Mkv(RawVolume v, long off) {
    int l1, l2;
    long hdrSize = Vint(v, off + 4, out l1);
    if (hdrSize < 0) return 0;
    long seg = off + 4 + l1 + hdrSize;
    if (v.BE32(seg) != 0x18538067) return 0;
    long segSize = Vint(v, seg + 4, out l2);
    if (segSize < 0) return 0;   // unknown size: cannot tell where it ends
    long total = seg + 4 + l2 + segSize - off;
    return total < 16L * 1024 * MB ? total : 0;
  }

  static long Mp4(RawVolume v, long off, ref string ext, ref int cat) {
    byte[] brand = v.Peek(off + 8, 4);
    string b = brand == null ? "" : Encoding.ASCII.GetString(brand);
    if (b == "heic" || b == "heix" || b == "mif1" || b == "msf1" || b == "avif") { ext = b == "avif" ? "avif" : "heic"; cat = 0; }
    else if (b == "qt  ") { ext = "mov"; }
    else if (b == "M4A " || b == "M4B ") { ext = "m4a"; cat = 3; }
    else if (b.StartsWith("3g")) { ext = "3gp"; }
    string known = "|ftyp|moov|mdat|free|skip|wide|uuid|meta|pdin|moof|mfra|sidx|styp|prft|emsg|iinf|iloc|idat|iprp|pitm|iref|";
    long p = off, cap = off + 32L * 1024 * MB;
    bool data = false, index = false;
    while (p < cap) {
      long size = v.BE32(p);
      byte[] t = v.Peek(p + 4, 4);
      if (t == null) break;
      string type = Encoding.ASCII.GetString(t);
      if (!known.Contains("|" + type + "|")) break;
      if (size == 1) size = (long)v.BE64(p + 8);
      if (size < 8) break;
      if (type == "mdat" || type == "idat") data = true;
      if (type == "moov" || type == "meta") index = true;
      p += size;
    }
    if (!(data || index) || p <= off + 16) return 0;
    return p - off;
  }

  // Camera date from EXIF ("YYYY:MM:DD HH:MM:SS" in the first 64 KB), as FILETIME.
  static long ExifDate(RawVolume v, long off) {
    byte[] b = v.Peek(off, 65536);
    if (b == null) return 0;
    for (int i = 0; i + 19 <= b.Length; i++) {
      if (b[i + 4] != ':' || b[i + 7] != ':' || b[i + 10] != ' ' || b[i + 13] != ':' || b[i + 16] != ':') continue;
      if (b[i] != '1' && b[i] != '2') continue;
      try {
        string s = Encoding.ASCII.GetString(b, i, 19);
        DateTime d = DateTime.ParseExact(s, "yyyy:MM:dd HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture);
        if (d.Year >= 1995 && d <= DateTime.Now.AddDays(1)) return d.ToFileTime();
      } catch { }
    }
    return 0;
  }

  // Copies [offset, offset+length) of the volume into a file.
  public static long[] Recover(string vol, long[] offsets, long[] lengths, string[] names, string destDir) {
    long ok = 0, failed = 0;
    using (RawVolume v = new RawVolume(vol)) {
      if (Path.GetPathRoot(Path.GetFullPath(destDir)).TrimEnd('\\').Equals(vol.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
        throw new Exception("Refusing to write recovered files to the drive being recovered.");
      Directory.CreateDirectory(destDir);
      byte[] buf = new byte[(int)Math.Max(v.ClusterSize, 4 * MB)];
      for (int i = 0; i < offsets.Length; i++) {
        try {
          string target = Unique(Path.Combine(destDir, names[i]));
          using (FileStream o = new FileStream(target, FileMode.CreateNew, FileAccess.Write)) {
            long left = lengths[i], pos = offsets[i];
            while (left > 0) {
              long aligned = (pos / v.Sector) * v.Sector;
              int lead = (int)(pos - aligned);
              int want = (int)Math.Min(buf.Length, ((lead + left + v.Sector - 1) / v.Sector) * v.Sector);
              int got = v.ReadRaw(aligned, buf, want);
              if (got <= lead) break;
              int write = (int)Math.Min(got - lead, left);
              o.Write(buf, lead, write);
              left -= write; pos += write;
            }
          }
          ok++;
        } catch { failed++; }
      }
    }
    return new long[] { ok, failed };
  }

  public static string Unique(string target) {
    string dir = Path.GetDirectoryName(target), stem = Path.GetFileNameWithoutExtension(target), ext = Path.GetExtension(target);
    string t = target;
    for (int k = 2; File.Exists(t); k++) t = Path.Combine(dir, stem + " (" + k + ")" + ext);
    return t;
  }
}


// Same filter as NtfsRecover.Filter (each source compiles on its own).
public class ScanFilter {
  public HashSet<string> Exts;
  public long Since, Until;
  public string Name;
  public static ScanFilter Make(string[] exts, long since, long until, string name) {
    ScanFilter f = new ScanFilter();
    if (exts != null && exts.Length > 0) { f.Exts = new HashSet<string>(StringComparer.OrdinalIgnoreCase); foreach (string e in exts) if (!string.IsNullOrEmpty(e)) f.Exts.Add(e.StartsWith(".") ? e : "." + e); }
    f.Since = since; f.Until = until;
    f.Name = string.IsNullOrEmpty(name) ? null : name;
    return f;
  }
  public bool Pass(string fileName, long filetime) {
    if (Exts != null && Exts.Count > 0) { int dot = fileName.LastIndexOf('.'); if (dot < 0 || !Exts.Contains(fileName.Substring(dot))) return false; }
    if (Name != null && fileName.IndexOf(Name, StringComparison.OrdinalIgnoreCase) < 0) return false;
    if (Since > 0 && filetime > 0 && filetime < Since) return false;
    if (Until > 0 && filetime > Until) return false;
    if (Since > 0 && filetime <= 0) return false;
    return true;
  }
}

public static class ShadowFind {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct FIND { public uint Attr; public uint C1, C2, A1, A2, W1, W2; public uint SizeHigh; public uint SizeLow; public uint Tag; public uint R1;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string Alt; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindFirstFileExW(string name, int level, out FIND data, int op, IntPtr filter, int flags);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool FindNextFileW(IntPtr h, out FIND data);
  [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern uint GetFileAttributesW(string path);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CopyFileW(string from, string to, bool failIfExists);

  static readonly HashSet<string> Skip = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "Windows", "Program Files", "Program Files (x86)", "ProgramData", "$Recycle.Bin", "System Volume Information", "Recovery",
    "$WinREAgent", "AppData", "node_modules", ".git", "Temp", "PerfLogs", "MSOCache", "Config.Msi", "OneDriveTemp"
  };

  // devices: \\?\GLOBALROOT\Device\HarddiskVolumeShadowCopyN, newest first. Each deleted file is reported once (newest copy).
  public static long Scan(string vol, string[] devices, string[] roots, string outPath, string progressPath, string stopPath) {
    return Scan(vol, devices, roots, outPath, progressPath, stopPath, null, 0, 0, null);
  }

  public static long Scan(string vol, string[] devices, string[] roots, string outPath, string progressPath, string stopPath, string[] exts, long since, long until, string name) {
    ScanFilter filter = ScanFilter.Make(exts, since, until, name);
    long found = 0;
    HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    using (StreamWriter w = new StreamWriter(outPath, true, new UTF8Encoding(false))) {
      for (int s = 0; s < devices.Length; s++) {
        try { File.WriteAllText(progressPath, "shadow " + s + " " + devices.Length + " " + found); } catch { }
        foreach (string root in roots) {
          Stack<string> stack = new Stack<string>();
          stack.Push(root.TrimEnd('\\'));
          long visited = 0;
          while (stack.Count > 0) {
            if (stopPath != null && File.Exists(stopPath)) return found;
            string rel = stack.Pop();
            FIND d;
            IntPtr h = FindFirstFileExW(devices[s] + rel + "\\*", 1, out d, 0, IntPtr.Zero, 2);
            if (h == new IntPtr(-1)) continue;
            try {
              do {
                if (d.Name == "." || d.Name == "..") continue;
                bool dir = (d.Attr & 0x10) != 0, link = (d.Attr & 0x400) != 0;
                string childRel = rel + "\\" + d.Name;
                if (dir) { if (!link && !Skip.Contains(d.Name)) stack.Push(childRel); continue; }
                if (++visited > 2000000) break;
                long ftw = ((long)d.W2 << 32) | d.W1;
                if (!filter.Pass(d.Name, ftw)) continue;
                // Deleted = present in the snapshot, missing on the drive now.
                if (GetFileAttributesW(vol + childRel) != 0xFFFFFFFF) continue;
                if (!seen.Add(childRel)) continue;
                long size = ((long)d.SizeHigh << 32) | d.SizeLow;
                long ft = ((long)d.W2 << 32) | d.W1;
                w.Write(s); w.Write('\t'); w.Write(size); w.Write('\t'); w.Write(ft); w.Write('\t'); w.Write(childRel.Replace('\t', ' ')); w.Write('\n');
                found++;
                if (found % 50 == 0) w.Flush();
              } while (FindNextFileW(h, out d));
            } finally { FindClose(h); }
          }
        }
      }
      w.Flush();
    }
    return found;
  }

  public static long[] Recover(string[] sources, string[] names, string destDir) {
    long ok = 0, failed = 0;
    Directory.CreateDirectory(destDir);
    for (int i = 0; i < sources.Length; i++) {
      string target = Carver.Unique(Path.Combine(destDir, names[i]));
      if (CopyFileW(sources[i], target, true)) ok++; else failed++;
    }
    return new long[] { ok, failed };
  }
}
}
`;
