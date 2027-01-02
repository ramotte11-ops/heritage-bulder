/**
 * 07-MUSIQUE — niveau sonore perçu d'un morceau (ITU-R BS.1770-4 : filtre K,
 * blocs de 400 ms recouverts à 75 %, seuils absolu -70 et relatif -10), pour
 * que chaque chanson accompagne l'hommage au même niveau discret.
 */

class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(private readonly b0: number, private readonly b1: number, private readonly b2: number, private readonly a1: number, private readonly a2: number) {}

  next(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function kWeighting(sampleRate: number): [Biquad, Biquad] {
  const shelf = () => {
    const q = 0.7071752369554196;
    const k = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
    const vh = 10 ** (3.999843853973347 / 20);
    const vb = vh ** 0.4996667741545416;
    const a0 = 1 + k / q + k * k;
    return new Biquad((vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0);
  };
  const highPass = () => {
    const q = 0.5003270373238773;
    const k = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
    const a0 = 1 + k / q + k * k;
    return new Biquad(1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0);
  };
  return [shelf(), highPass()];
}

const lufs = (energy: number) => -0.691 + 10 * Math.log10(energy);
const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Mesure au fil de l'eau : `add` par tranches, puis `result`. */
export class LoudnessMeter {
  private readonly filters: [Biquad, Biquad][];
  private readonly step: number;
  private readonly tenths: number[] = [];
  private sum = 0;
  private count = 0;
  private highest = 0;

  constructor(channels: number, sampleRate: number) {
    this.filters = Array.from({ length: channels }, () => kWeighting(sampleRate));
    this.step = Math.round(sampleRate / 10);
  }

  add(channels: readonly Float32Array[]): void {
    for (let i = 0; i < channels[0].length; i += 1) {
      for (let c = 0; c < channels.length; c += 1) {
        const sample = channels[c][i];
        const size = Math.abs(sample);
        if (size > this.highest) this.highest = size;
        const [shelf, highPass] = this.filters[c];
        const weighted = highPass.next(shelf.next(sample));
        this.sum += weighted * weighted;
      }
      this.count += 1;
      if (this.count === this.step) {
        this.tenths.push(this.sum / this.count);
        this.sum = 0;
        this.count = 0;
      }
    }
  }

  /** `loudness` vaut `-Infinity` pour un morceau silencieux. */
  result(): { loudness: number; peak: number } {
    const blocks: number[] = [];
    for (let i = 3; i < this.tenths.length; i += 1) blocks.push(mean(this.tenths.slice(i - 3, i + 1)));
    const heard = blocks.filter((energy) => energy > 0 && lufs(energy) > -70);
    if (heard.length === 0) return { loudness: -Infinity, peak: this.highest };
    const gate = lufs(mean(heard)) - 10;
    return { loudness: lufs(mean(heard.filter((energy) => lufs(energy) > gate))), peak: this.highest };
  }
}
