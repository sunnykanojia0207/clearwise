/** Plain meaning of common Windows Update error codes (renderer copy). */
export const UPDATE_ERRORS_UI: Record<string, string> = {
  '0x800F0922': 'not enough space, or the small system partition is full. Free up space and try again.',
  '0x80070070': 'the drive is full. Free up space and try again.',
  '0x800F081F': 'Windows files are damaged. Run “Repair system files” (Advanced tools), then try again.',
  '0x80073712': 'Windows files are damaged. Run “Repair system files” (Advanced tools), then try again.',
  '0x800F0831': 'an earlier update is missing. Repair system files, then reset Windows Update.',
  '0x80070002': 'update files went missing. Use “Windows Update is stuck or failing” below.',
  '0x80240034': 'the download failed. Use “Windows Update is stuck or failing” below.',
  '0x8024402C': 'Windows could not reach the update server. Check your internet connection or proxy.',
  '0x80072EFE': 'the connection dropped during the download. Check your internet.',
  '0x80070643': 'an installer failed, often because the recovery partition is too small. Microsoft usually re-releases these.',
  '0x8007000D': 'update files are corrupted. Use “Windows Update is stuck or failing” below.',
};
