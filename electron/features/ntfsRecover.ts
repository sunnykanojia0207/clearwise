/**
 * C# source (C# 5, compiled by Windows PowerShell's Add-Type inside the
 * elevated process) for finding and recovering deleted files on NTFS.
 *
 * Scan: reads the volume's master file table ($MFT) in large chunks, applies
 * each record's update-sequence fixup, and lists records that are not in use
 * but still have a name and data. Each one's clusters are checked against the
 * volume bitmap: all free = good chance, some reused = partial, all reused =
 * overwritten. Candidates are then verified by reading their first bytes:
 * blank data = erased by the drive (SSD TRIM), a known type with the wrong
 * header = overwritten. Output lines: record<TAB>size<TAB>filetime<TAB>state<TAB>dataOffset<TAB>path
 * (dataOffset: byte offset of its first cluster, so a carved copy can be matched).
 *
 * Recover: re-reads each record and copies its data (resident bytes or the
 * clusters of its data runs, sparse runs as zeros) to a destination folder.
 * The source volume is only ever opened for reading.
 */
export const NTFS_RECOVER_SOURCE = String.raw`
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Clearwise {
public class NtfsRecover {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] inBuf, int inLen, byte[] outBuf, int outLen, out int ret, IntPtr ov);

  const uint FSCTL_GET_NTFS_VOLUME_DATA = 0x00090064;
  const uint FSCTL_GET_VOLUME_BITMAP = 0x0009006F;

  SafeFileHandle handle;
  FileStream stream;
  string volume;   // e.g. "D:"
  long bytesPerCluster;
  int bytesPerRecord;
  long totalClusters;
  List<long[]> mftRuns;      // [lcn, clusters]; lcn = -1 for sparse
  long recordCount;
  byte[] bitmap;


  // Scan filters: extensions (".jpg"), FILETIME range (0 = open), name text. Empty = everything.
  public class Filter {
    public HashSet<string> Exts;
    public long Since, Until;
    public string Name;
    public static Filter Make(string[] exts, long since, long until, string name) {
      Filter f = new Filter();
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

  class Rec {
    public string Name;
    public long Parent;
    public int ParentSeq;
    public int Seq;
    public bool InUse;
    public bool Dir;
    public int NameSpace = 9;
  }

  NtfsRecover(string vol) {
    volume = vol.TrimEnd('\\').ToUpperInvariant();
    handle = CreateFile("\\\\.\\" + vol.TrimEnd('\\'), 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
    if (handle.IsInvalid) throw new Exception("Cannot open " + vol + " for reading (error " + Marshal.GetLastWin32Error() + ").");
    stream = new FileStream(handle, FileAccess.Read, 1, false);
    byte[] vd = new byte[128];
    int ret;
    if (!DeviceIoControl(handle, FSCTL_GET_NTFS_VOLUME_DATA, null, 0, vd, vd.Length, out ret, IntPtr.Zero))
      throw new Exception(vol + " is not an NTFS drive. Deep scan supports NTFS drives (Windows drives and most internal disks).");
    totalClusters = BitConverter.ToInt64(vd, 16);
    bytesPerCluster = BitConverter.ToUInt32(vd, 44);
    bytesPerRecord = (int)BitConverter.ToUInt32(vd, 48);
    long mftStart = BitConverter.ToInt64(vd, 64);

    // Record 0 describes the MFT itself, including where its pieces are.
    byte[] r0 = ReadAt(mftStart * bytesPerCluster, RoundUp(bytesPerRecord, (int)bytesPerCluster));
    if (!Fixup(r0, 0)) throw new Exception("The file table of " + vol + " could not be read.");
    long mftSize;
    mftRuns = DataRuns(r0, 0, out mftSize);
    if (mftRuns == null || mftRuns.Count == 0) throw new Exception("The file table of " + vol + " could not be read.");
    recordCount = mftSize / bytesPerRecord;
  }

  static int RoundUp(int n, int m) { return ((n + m - 1) / m) * m; }

  byte[] ReadAt(long offset, int length) {
    byte[] b = new byte[length];
    stream.Position = offset;
    int got = 0;
    while (got < length) {
      int n = stream.Read(b, got, length - got);
      if (n <= 0) break;
      got += n;
    }
    return b;
  }

  bool Fixup(byte[] b, int off) {
    if (off + bytesPerRecord > b.Length) return false;
    if (b[off] != 'F' || b[off + 1] != 'I' || b[off + 2] != 'L' || b[off + 3] != 'E') return false;
    int usaOff = BitConverter.ToUInt16(b, off + 4);
    int usaCount = BitConverter.ToUInt16(b, off + 6);
    if (usaOff < 0x28 || usaCount < 2 || usaOff + usaCount * 2 > bytesPerRecord) return false;
    for (int i = 1; i < usaCount; i++) {
      int pos = off + i * 512 - 2;
      if (pos + 1 >= off + bytesPerRecord) break;
      if (b[pos] != b[off + usaOff] || b[pos + 1] != b[off + usaOff + 1]) return false;
      b[pos] = b[off + usaOff + i * 2];
      b[pos + 1] = b[off + usaOff + i * 2 + 1];
    }
    return true;
  }

  static List<long[]> ParseRuns(byte[] b, int p, int end) {
    List<long[]> list = new List<long[]>();
    long lcn = 0;
    while (p < end && b[p] != 0) {
      int h = b[p];
      int ll = h & 0xF, ol = (h >> 4) & 0xF;
      p++;
      if (ll == 0 || ll > 8 || ol > 8 || p + ll + ol > end) return null;
      long len = 0;
      for (int i = 0; i < ll; i++) len |= ((long)b[p + i]) << (8 * i);
      p += ll;
      if (ol == 0) { list.Add(new long[] { -1, len }); continue; }
      long delta = 0;
      for (int i = 0; i < ol; i++) delta |= ((long)b[p + i]) << (8 * i);
      if (ol < 8 && (b[p + ol - 1] & 0x80) != 0) delta |= -1L << (8 * ol);
      p += ol;
      lcn += delta;
      list.Add(new long[] { lcn, len });
    }
    return list;
  }

  // Unnamed $DATA attribute: runs for non-resident data (null if resident or missing).
  List<long[]> DataRuns(byte[] b, int off, out long realSize) {
    realSize = 0;
    int a = off + BitConverter.ToUInt16(b, off + 0x14);
    int end = off + bytesPerRecord;
    while (a + 16 <= end) {
      uint type = BitConverter.ToUInt32(b, a);
      if (type == 0xFFFFFFFF) break;
      int len = BitConverter.ToInt32(b, a + 4);
      if (len <= 0 || a + len > end) break;
      if (type == 0x80 && b[a + 9] == 0 && b[a + 8] == 1) {
        realSize = BitConverter.ToInt64(b, a + 48);
        int runOff = BitConverter.ToUInt16(b, a + 32);
        return ParseRuns(b, a + runOff, a + len);
      }
      a += len;
    }
    return null;
  }

  // Byte offset on the volume of MFT record n.
  long RecordOffset(long n) {
    long byteInMft = n * bytesPerRecord;
    long vcn = byteInMft / bytesPerCluster;
    long within = byteInMft % bytesPerCluster;
    foreach (long[] run in mftRuns) {
      if (vcn < run[1]) return run[0] < 0 ? -1 : (run[0] + vcn) * bytesPerCluster + within;
      vcn -= run[1];
    }
    return -1;
  }

  void LoadBitmap() {
    byte[] input = new byte[8];
    int size = (int)Math.Min(int.MaxValue - 64, totalClusters / 8 + 64);
    byte[] outBuf = new byte[size + 16];
    int ret;
    if (!DeviceIoControl(handle, FSCTL_GET_VOLUME_BITMAP, input, 8, outBuf, outBuf.Length, out ret, IntPtr.Zero)) { bitmap = null; return; }
    bitmap = new byte[ret - 16];
    Buffer.BlockCopy(outBuf, 16, bitmap, 0, bitmap.Length);
  }

  bool ClusterUsed(long lcn) {
    if (bitmap == null || lcn < 0) return false;
    long i = lcn >> 3;
    if (i >= bitmap.Length) return true;
    return (bitmap[i] & (1 << (int)(lcn & 7))) != 0;
  }

  // 0 good, 1 partial, 2 overwritten.
  int Chance(List<long[]> runs) {
    long used = 0, total = 0;
    foreach (long[] run in runs) {
      if (run[0] < 0) continue;
      long step = Math.Max(1, run[1] / 256);   // sample long runs
      for (long c = 0; c < run[1]; c += step) { total++; if (ClusterUsed(run[0] + c)) used++; }
    }
    if (total == 0 || used == 0) return 0;
    return used >= total ? 2 : 1;
  }

  public static long Scan(string vol, string listPath, string progressPath) {
    return Scan(vol, listPath, progressPath, null, 0, 0, null);
  }

  public static long Scan(string vol, string listPath, string progressPath, string[] exts, long since, long until, string name) {
    NtfsRecover v = new NtfsRecover(vol);
    try { return v.DoScan(listPath, progressPath, Filter.Make(exts, since, until, name)); } finally { v.stream.Dispose(); }
  }

  long DoScan(string listPath, string progressPath, Filter filter) {
    LoadBitmap();
    Rec[] recs = new Rec[recordCount];
    List<long> deleted = new List<long>();
    Dictionary<long, long[]> info = new Dictionary<long, long[]>();   // record -> size, mtime, state
    int chunk = (int)Math.Max(bytesPerCluster, (4 * 1024 * 1024 / bytesPerCluster) * bytesPerCluster);
    long recNo = 0;
    long lastReport = 0;
    foreach (long[] run in mftRuns) {
      long runBytes = run[1] * bytesPerCluster;
      for (long pos = 0; pos < runBytes && recNo < recordCount; pos += chunk) {
        int len = (int)Math.Min(chunk, runBytes - pos);
        byte[] buf = run[0] < 0 ? new byte[len] : ReadAt(run[0] * bytesPerCluster + pos, len);
        for (int off = 0; off + bytesPerRecord <= len && recNo < recordCount; off += bytesPerRecord, recNo++) {
          if (!Fixup(buf, off)) continue;
          if (BitConverter.ToInt64(buf, off + 0x20) != 0) continue;   // extension record
          int flags = BitConverter.ToUInt16(buf, off + 0x16);
          Rec r = new Rec();
          r.InUse = (flags & 1) != 0;
          r.Dir = (flags & 2) != 0;
          r.Seq = BitConverter.ToUInt16(buf, off + 0x10);
          long mtime = 0, dataSize = -1, firstOff = -1;
          int state = 3;
          bool hasList = false;
          int a = off + BitConverter.ToUInt16(buf, off + 0x14);
          int end = off + bytesPerRecord;
          while (a + 16 <= end) {
            uint type = BitConverter.ToUInt32(buf, a);
            if (type == 0xFFFFFFFF) break;
            int alen = BitConverter.ToInt32(buf, a + 4);
            if (alen <= 0 || a + alen > end) break;
            bool nonRes = buf[a + 8] == 1;
            int nameLen = buf[a + 9];
            if (type == 0x10 && !nonRes) {
              int c = a + BitConverter.ToUInt16(buf, a + 20);
              // Later of "changed" and "record updated": the record update tracks deletion more closely.
              if (c + 24 <= end) mtime = Math.Max(BitConverter.ToInt64(buf, c + 8), BitConverter.ToInt64(buf, c + 16));
            } else if (type == 0x20) {
              hasList = true;
            } else if (type == 0x30 && !nonRes) {
              int c = a + BitConverter.ToUInt16(buf, a + 20);
              if (c + 0x42 <= end) {
                int nlen = buf[c + 0x40];
                int ns = buf[c + 0x41];
                // Prefer the long (Win32) name over the 8.3 DOS one.
                int rank = ns == 1 || ns == 3 ? 0 : ns == 0 ? 1 : 2;
                if (rank < r.NameSpace && c + 0x42 + nlen * 2 <= end) {
                  r.NameSpace = rank;
                  long pref = BitConverter.ToInt64(buf, c);
                  r.Parent = pref & 0xFFFFFFFFFFFFL;
                  r.ParentSeq = (int)((pref >> 48) & 0xFFFF);
                  r.Name = Encoding.Unicode.GetString(buf, c + 0x42, nlen * 2);
                }
              }
            } else if (type == 0x80 && nameLen == 0 && !r.Dir) {
              int aflags = BitConverter.ToUInt16(buf, a + 12);
              if (!nonRes) {
                dataSize = BitConverter.ToUInt32(buf, a + 16);
                state = 0;   // contents live inside the record itself
              } else if ((aflags & 0x4001) != 0) {
                dataSize = BitConverter.ToInt64(buf, a + 48);
                state = 3;   // compressed or encrypted: not supported
              } else {
                dataSize = BitConverter.ToInt64(buf, a + 48);
                List<long[]> runs = ParseRuns(buf, a + BitConverter.ToUInt16(buf, a + 32), a + alen);
                state = runs == null ? 3 : Chance(runs);
                if (runs != null && runs.Count > 0 && runs[0][0] >= 0) firstOff = runs[0][0] * bytesPerCluster;
              }
            }
            a += alen;
          }
          if (r.Name == null) continue;
          recs[recNo] = r;
          if (!r.InUse && !r.Dir && dataSize > 0 && !hasList && recNo > 23 && filter.Pass(r.Name, mtime)) {
            deleted.Add(recNo);
            info[recNo] = new long[] { dataSize, mtime, state, firstOff };
          }
        }
        if (recNo - lastReport > 20000) { lastReport = recNo; try { File.WriteAllText(progressPath, "quick " + recNo + " " + recordCount + " " + deleted.Count); } catch { } }
      }
    }
    try { File.WriteAllText(progressPath, "quick " + recordCount + " " + recordCount + " " + deleted.Count); } catch { }

    // Verify: read each candidate's first 4 KB. The free-space map only says the space was not
    // reused; SSDs erase deleted data (TRIM), and a header that does not match the file type
    // means the data there is something else now.
    int checkedCount = 0;
    foreach (long n in deleted) {
      long[] i = info[n];
      if (i[2] <= 1 && i[3] >= 0) {
        int verdict = Verify(i[3], recs[n].Name);
        if (verdict >= 0) i[2] = verdict;
      }
      if (++checkedCount % 2000 == 0) { try { File.WriteAllText(progressPath, "verify " + checkedCount + " " + deleted.Count + " " + deleted.Count); } catch { } }
    }

    Dictionary<long, string> pathCache = new Dictionary<long, string>();
    using (StreamWriter w = new StreamWriter(listPath, false, new UTF8Encoding(false))) {
      foreach (long n in deleted) {
        Rec r = recs[n];
        long[] i = info[n];
        string folder = FolderOf(recs, r.Parent, r.ParentSeq, pathCache, 0);
        w.Write(n); w.Write('\t'); w.Write(i[0]); w.Write('\t'); w.Write(i[1]); w.Write('\t'); w.Write(i[2]); w.Write('\t'); w.Write(i[3]); w.Write('\t');
        w.Write(volume + folder + "\\" + r.Name.Replace('\t', ' ').Replace('\n', ' ')); w.Write('\n');
      }
    }
    return deleted.Count;
  }


  // Known file headers by extension; null = no check (only the blank test applies).
  static byte[] Magic(string ext, out int at) {
    at = 0;
    switch (ext) {
      case ".jpg": case ".jpeg": return new byte[] { 0xFF, 0xD8, 0xFF };
      case ".png": return new byte[] { 0x89, 0x50, 0x4E, 0x47 };
      case ".gif": return new byte[] { 0x47, 0x49, 0x46, 0x38 };
      case ".bmp": return new byte[] { 0x42, 0x4D };
      case ".pdf": return new byte[] { 0x25, 0x50, 0x44, 0x46 };
      case ".zip": case ".docx": case ".xlsx": case ".pptx": case ".odt": case ".ods": case ".odp": case ".epub": case ".apk": case ".jar": return new byte[] { 0x50, 0x4B };
      case ".7z": return new byte[] { 0x37, 0x7A, 0xBC, 0xAF };
      case ".rar": return new byte[] { 0x52, 0x61, 0x72, 0x21 };
      case ".mp4": case ".mov": case ".m4a": case ".m4v": case ".3gp": case ".heic": case ".heif": case ".avif": at = 4; return new byte[] { 0x66, 0x74, 0x79, 0x70 };
      case ".mkv": case ".webm": return new byte[] { 0x1A, 0x45, 0xDF, 0xA3 };
      case ".wav": case ".avi": case ".webp": return new byte[] { 0x52, 0x49, 0x46, 0x46 };
      case ".exe": case ".dll": return new byte[] { 0x4D, 0x5A };
      case ".doc": case ".xls": case ".ppt": case ".msg": return new byte[] { 0xD0, 0xCF, 0x11, 0xE0 };
    }
    return null;
  }

  // 4 = erased (blank), 2 = overwritten (wrong header), -1 = looks fine.
  int Verify(long offset, string name) {
    byte[] b;
    try { b = ReadAt(offset, 4096); } catch { return -1; }
    bool blank = true;
    for (int k = 0; k < b.Length; k++) if (b[k] != 0) { blank = false; break; }
    if (blank) return 4;
    int dot = name.LastIndexOf('.');
    if (dot < 0) return -1;
    int at;
    byte[] m = Magic(name.Substring(dot).ToLowerInvariant(), out at);
    if (m == null) return -1;
    for (int k = 0; k < m.Length; k++) if (b[at + k] != m[k]) return 2;
    return -1;
  }

  // Folder path from the root (record 5); "\(unknown folder)" when a parent was reused.
  string FolderOf(Rec[] recs, long parent, int parentSeq, Dictionary<long, string> cache, int depth) {
    if (parent == 5) return "";
    if (depth > 64 || parent < 0 || parent >= recs.Length) return "\\(unknown folder)";
    Rec p = recs[parent];
    if (p == null || !p.Dir || (parentSeq != 0 && p.Seq != parentSeq && p.Seq != parentSeq + 1)) return "\\(unknown folder)";
    string cached;
    if (cache.TryGetValue(parent, out cached)) return cached;
    string s = FolderOf(recs, p.Parent, p.ParentSeq, cache, depth + 1) + "\\" + p.Name;
    cache[parent] = s;
    return s;
  }

  public static long[] Recover(string vol, long[] records, string destDir) {
    NtfsRecover v = new NtfsRecover(vol);
    long ok = 0, failed = 0;
    try {
      if (Path.GetPathRoot(Path.GetFullPath(destDir)).TrimEnd('\\').Equals(vol.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
        throw new Exception("Refusing to write recovered files to the drive being recovered.");
      Directory.CreateDirectory(destDir);
      foreach (long n in records) {
        try { if (v.RecoverOne(n, destDir)) ok++; else failed++; } catch { failed++; }
      }
    } finally { v.stream.Dispose(); }
    return new long[] { ok, failed };
  }

  bool RecoverOne(long n, string destDir) {
    long off = RecordOffset(n);
    if (off < 0) return false;
    long aligned = (off / bytesPerCluster) * bytesPerCluster;
    int lead = (int)(off - aligned);
    byte[] buf = ReadAt(aligned, RoundUp(lead + bytesPerRecord, (int)bytesPerCluster));
    if (!Fixup(buf, lead)) return false;
    if ((BitConverter.ToUInt16(buf, lead + 0x16) & 1) != 0) return false;   // in use again: not ours any more
    string name = null; int rank = 9;
    byte[] resident = null; List<long[]> runs = null; long size = 0;
    int a = lead + BitConverter.ToUInt16(buf, lead + 0x14);
    int end = lead + bytesPerRecord;
    while (a + 16 <= end) {
      uint type = BitConverter.ToUInt32(buf, a);
      if (type == 0xFFFFFFFF) break;
      int alen = BitConverter.ToInt32(buf, a + 4);
      if (alen <= 0 || a + alen > end) break;
      bool nonRes = buf[a + 8] == 1;
      if (type == 0x30 && !nonRes) {
        int c = a + BitConverter.ToUInt16(buf, a + 20);
        int nlen = buf[c + 0x40]; int ns = buf[c + 0x41];
        int r = ns == 1 || ns == 3 ? 0 : ns == 0 ? 1 : 2;
        if (r < rank) { rank = r; name = Encoding.Unicode.GetString(buf, c + 0x42, nlen * 2); }
      } else if (type == 0x80 && buf[a + 9] == 0) {
        if (!nonRes) {
          int clen = BitConverter.ToInt32(buf, a + 16);
          int coff = BitConverter.ToUInt16(buf, a + 20);
          resident = new byte[clen];
          Buffer.BlockCopy(buf, a + coff, resident, 0, clen);
        } else {
          if ((BitConverter.ToUInt16(buf, a + 12) & 0x4001) != 0) return false;
          size = BitConverter.ToInt64(buf, a + 48);
          runs = ParseRuns(buf, a + BitConverter.ToUInt16(buf, a + 32), a + alen);
        }
      }
      a += alen;
    }
    if (name == null || (resident == null && runs == null)) return false;
    foreach (char ch in Path.GetInvalidFileNameChars()) name = name.Replace(ch, '_');
    string target = Path.Combine(destDir, name);
    string stem = Path.GetFileNameWithoutExtension(name), ext = Path.GetExtension(name);
    for (int k = 2; File.Exists(target); k++) target = Path.Combine(destDir, stem + " (" + k + ")" + ext);
    using (FileStream o = new FileStream(target, FileMode.CreateNew, FileAccess.Write)) {
      if (resident != null) { o.Write(resident, 0, resident.Length); return true; }
      long left = size;
      int block = (int)Math.Max(bytesPerCluster, (1024 * 1024 / bytesPerCluster) * bytesPerCluster);
      foreach (long[] run in runs) {
        long runBytes = run[1] * bytesPerCluster;
        for (long p = 0; p < runBytes && left > 0; p += block) {
          int len = (int)Math.Min(block, runBytes - p);
          byte[] data = run[0] < 0 ? new byte[len] : ReadAt(run[0] * bytesPerCluster + p, len);
          int write = (int)Math.Min(len, left);
          o.Write(data, 0, write);
          left -= write;
        }
        if (left <= 0) break;
      }
    }
    return true;
  }
}
}
`;
