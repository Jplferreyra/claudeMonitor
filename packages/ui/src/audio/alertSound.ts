let ctx: AudioContext | null = null;

export function initAudioContext(): void {
  if (ctx) return;
  try {
    ctx = new AudioContext();
  } catch { /* not available */ }
}

export function playAlertSound(): void {
  try {
    if (!ctx) ctx = new AudioContext();
    const play = () => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.connect(gain);
      gain.connect(ctx!.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx!.currentTime);
      gain.gain.setValueAtTime(0.3, ctx!.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx!.currentTime + 0.4);
      osc.start(ctx!.currentTime);
      osc.stop(ctx!.currentTime + 0.4);
    };
    if (ctx.state === 'suspended') {
      ctx.resume().then(play);
    } else {
      play();
    }
  } catch { /* AudioContext may not be available in all environments */ }
}
