'use strict';

/**
 * TokPure — 视频转音频
 *
 * 流程：选择 / 拖入视频 → 读取音轨 → 按目标格式转码 → 保存到本地目录。
 * 全程使用内置 FFmpeg，本地处理，不上传。
 *
 * 质量说明：
 *   - MP3 默认 320 kbps（LAME 最高档），可选 128/192/256；
 *   - M4A 使用 AAC，默认 256 kbps；
 *   - WAV / FLAC 为无损，忽略码率选项；
 *   - 采样率默认保留源，可选 44.1kHz / 48kHz。
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { app } = require('electron');
const ffmpegMod = require('./ffmpeg');

const FORMATS = {
  mp3: { ext: 'mp3', codec: 'libmp3lame', lossy: true, mux: [] },
  m4a: { ext: 'm4a', codec: 'aac', lossy: true, mux: ['-movflags', '+faststart'] },
  wav: { ext: 'wav', codec: 'pcm_s16le', lossy: false, mux: [] },
  flac: { ext: 'flac', codec: 'flac', lossy: false, mux: ['-compression_level', '8'] },
  ogg: { ext: 'ogg', codec: 'libvorbis', lossy: true, mux: [] }
};

let busy = false;

function runFf(args, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegMod.getFfmpegPath(), args, { windowsHide: true });
    let err = '';
    child.stderr.on('data', (c) => {
      const s = c.toString();
      err += s;
      if (err.length > 200000) err = err.slice(-100000);
      if (onLine) s.split(/\r|\n/).forEach((l) => { if (l.trim()) onLine(l); });
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg 退出码 ${code}\n${err.slice(-600)}`));
    });
  });
}

function outputDir() {
  try {
    const store = require('./store');
    const dir = store.get().downloadDir;
    if (dir) return dir;
  } catch (_) { /* ignore */ }
  return app.getPath('downloads');
}

function uniqueOutput(input, ext) {
  const dir = outputDir();
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(input).replace(/\.[^.]+$/, '') || 'audio';
  let out = path.join(dir, `${base}.${ext}`);
  let n = 2;
  while (fs.existsSync(out)) {
    out = path.join(dir, `${base} (${n}).${ext}`);
    n += 1;
  }
  return out;
}

async function probe(input) {
  if (!input || !fs.existsSync(input)) throw new Error('文件不存在');
  const info = await ffmpegMod.probe(input);
  const st = fs.statSync(input);
  return {
    path: input,
    name: path.basename(input),
    size: st.size,
    duration: info.duration || 0,
    hasAudio: !!info.hasAudio,
    hasVideo: !!info.hasVideo
  };
}

/**
 * 转码。payload: { input, format, bitrate, sampleRate, onProgress }
 * sampleRate: 'original' | 44100 | 48000
 */
async function convert(payload = {}) {
  const { input, format = 'mp3', bitrate = 320, sampleRate = 'original' } = payload;
  const onProgress = payload.onProgress;
  if (!input || !fs.existsSync(input)) throw new Error('文件不存在');
  const spec = FORMATS[format];
  if (!spec) throw new Error('不支持的输出格式');
  if (busy) throw new Error('已有转换任务进行中，请稍候');

  const info = await probe(input);
  if (!info.hasAudio) throw new Error('这个视频没有音轨，无法转换');

  const out = uniqueOutput(input, spec.ext);
  const rate = String(sampleRate);
  const br = Math.max(64, Math.min(320, Number(bitrate) || 320));

  const args = ['-y', '-i', input, '-vn', '-map', '0:a:0', '-c:a', spec.codec];
  if (spec.lossy) {
    // Vorbis 不接受任意 -b:a 组合，用质量档位更稳
    if (format === 'ogg') args.push('-q:a', '8');
    else args.push('-b:a', `${br}k`);
  }
  if (rate === '44100' || rate === '48000') args.push('-ar', rate);
  args.push(...spec.mux, out);

  busy = true;
  try {
    if (onProgress) onProgress({ stage: '准备转换', percent: 1 });
    await runFf(args, (line) => {
      if (!onProgress) return;
      const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m && info.duration > 0) {
        const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
        onProgress({ stage: '提取音频', percent: Math.min(99, (t / info.duration) * 100) });
      }
    });
    if (onProgress) onProgress({ stage: '完成', percent: 100 });
    const st = fs.statSync(out);
    return {
      output: out,
      name: path.basename(out),
      size: st.size,
      duration: info.duration,
      format,
      bitrate: spec.lossy ? br : null,
      sampleRate: rate === 'original' ? null : Number(rate)
    };
  } finally {
    busy = false;
  }
}

/** 把转换结果另存到用户选择的位置。 */
async function saveAs({ file, name } = {}) {
  if (!file || !fs.existsSync(file)) throw new Error('转换结果不存在');
  const { dialog } = require('electron');
  const ext = path.extname(file).replace('.', '') || 'mp3';
  const filters = [{ name: ext.toUpperCase(), extensions: [ext] }];
  const res = await dialog.showSaveDialog({
    title: '保存音频',
    defaultPath: path.join(app.getPath('downloads'), name || path.basename(file)),
    filters
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  if (path.resolve(res.filePath) !== path.resolve(file)) {
    fs.copyFileSync(file, res.filePath);
  }
  return { canceled: false, path: res.filePath };
}

function reveal(file) {
  if (!file || !fs.existsSync(file)) throw new Error('文件不存在');
  const { shell } = require('electron');
  shell.showItemInFolder(file);
  return { ok: true };
}

module.exports = { FORMATS, probe, convert, saveAs, reveal, pickFilters: [
  'mp4', 'mov', 'webm', 'mkv', 'avi', 'flv', 'm4v', 'ts', 'mpg', 'mpeg', '3gp', 'wmv'
] };
