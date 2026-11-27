import { describe, expect, it } from 'vitest';
import { assertDeletable, isInside, type SafetyEnv } from '../electron/lib/safety';

const env: SafetyEnv = {
  systemRoot: 'C:\\Windows',
  programFiles: ['C:\\Program Files', 'C:\\Program Files (x86)'],
  programData: 'C:\\ProgramData',
  home: 'C:\\Users\\alex',
};

const ok = (p: string) => expect(() => assertDeletable(p, env)).not.toThrow();
const refused = (p: string) => expect(() => assertDeletable(p, env)).toThrow();

describe('assertDeletable', () => {
  it('refuses drive roots and relative paths', () => {
    refused('C:\\');
    refused('D:\\');
    refused('C:');
    refused('temp\\x');
  });

  it('refuses well-known folders themselves', () => {
    refused('C:\\Windows');
    refused('C:\\Users');
    refused('C:\\Users\\alex');
    refused('C:\\Users\\alex\\Documents');
    refused('C:\\Users\\alex\\Downloads\\');
    refused('c:\\users\\ALEX\\appdata\\local');
    refused('C:\\ProgramData');
  });

  it('refuses anything in Program Files except Steam caches', () => {
    refused('C:\\Program Files\\App\\cache');
    refused('C:\\Program Files (x86)\\Steam\\appcache');
    refused('C:\\Program Files (x86)\\Steam\\steamapps\\common\\Game');
    refused('C:\\Program Files (x86)\\Steam\\steamapps\\shadercache');
    ok('C:\\Program Files (x86)\\Steam\\steamapps\\shadercache\\730');
    ok('C:\\Program Files (x86)\\Steam\\appcache\\httpcache\\0a');
    ok('C:\\Program Files (x86)\\Steam\\logs\\content_log.txt');
  });

  it('allows only listed cache locations inside Windows', () => {
    ok('C:\\Windows\\Temp\\setup123');
    ok('C:\\Windows\\SoftwareDistribution\\Download\\abc');
    ok('C:\\Windows\\Minidump\\1.dmp');
    ok('C:\\Windows\\MEMORY.DMP');
    refused('C:\\Windows\\Temp'); // the folder itself is kept
    refused('C:\\Windows\\System32\\drivers');
    refused('C:\\Windows\\SoftwareDistribution\\DataStore');
    refused('C:\\Windows\\explorer.exe');
  });

  it('refuses .git folders anywhere', () => {
    refused('D:\\code\\app\\.git');
    refused('D:\\code\\app\\.git\\objects');
  });

  it('allows ordinary caches and project junk', () => {
    ok('C:\\Users\\alex\\AppData\\Local\\Temp\\foo.tmp');
    ok('C:\\Users\\alex\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache\\data_1');
    ok('D:\\code\\app\\node_modules');
    ok('C:\\Users\\alex\\Downloads\\setup.exe');
  });
});

describe('isInside', () => {
  it('matches case-insensitively and on segment boundaries', () => {
    expect(isInside('C:\\Windows', 'c:\\windows\\temp')).toBe(true);
    expect(isInside('C:\\Windows', 'C:\\WindowsApps')).toBe(false);
    expect(isInside('C:\\Windows\\', 'C:\\Windows')).toBe(true);
  });
});
