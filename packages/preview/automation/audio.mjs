// Installed only for tours that request audio.output. Defold HTML5 can
// stop submitting buffers entirely while its last master RMS stays nonzero.
// Observe the PCM queued by the engine without changing the audio graph.
export function observeAudioOutput() {
  const original = AudioBufferSourceNode.prototype.start;
  const recent = [];
  let context, submitted = 0;
  AudioBufferSourceNode.prototype.start = function (...args) {
    const value = original.apply(this, args);
    const buffer = this.buffer;
    if (!buffer || !buffer.length) return value;
    if (context !== this.context) {
      recent.length = submitted = 0;
      context = this.context;
    }
    let peak = 0;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      let squares = 0;
      for (let i = 0; i < data.length; i++) squares += data[i] * data[i];
      peak = Math.max(peak, Math.sqrt(squares / data.length));
    }
    const now = context.currentTime;
    const end = Math.max(now, args[0] ?? 0) + buffer.duration;
    recent.push({end, peak});
    submitted++;
    while (recent.length && recent[0].end < now - .25) recent.shift();
    return value;
  };
  window.threefoldAudioOutput = () => {
    if (!submitted) throw Error('No Web Audio buffers observed. Start a sound before checking output.');
    if (context.state !== 'running') throw Error('Web Audio context is ' + context.state);
    const since = context.currentTime - .25;
    let level = 0;
    for (const record of recent) if (record.end >= since) level = Math.max(level, record.peak);
    return { source: 'Web Audio buffers', submitted, level };
  };
}
