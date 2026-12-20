/* A smooth periodic radial profile, stored as a short Fourier series. */
export class PeriodicProfile {
  pitch: number;
  a0: number;
  cosCoeffs: number[] = [];
  sinCoeffs: number[] = [];

  constructor(
    pitch: number,
    a0: number,
    cosCoeffs: number[],
    sinCoeffs: number[],
  ) {
    this.pitch = pitch;
    this.a0 = a0;
    this.cosCoeffs = cosCoeffs;
    this.sinCoeffs = sinCoeffs;
  }

  getValue(u: number) {
    const x = (2.0 * Math.PI * u) / this.pitch;
    let value = this.a0;
    const minLength = Math.min(this.cosCoeffs.length, this.sinCoeffs.length);

    for (let i = 0; i < minLength; i++) {
      const a = this.cosCoeffs[i];
      const b = this.sinCoeffs[i];
      const k = i + 1;

      value += a * Math.cos(k * x) + b * Math.sin(k * x);
    }

    return value;
  }
}
