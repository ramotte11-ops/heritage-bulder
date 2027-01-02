/**
 * LAME, appelé dans le navigateur de la famille. Le module est un fichier à part
 * (public/lame, avec ses sources et sa licence) : il se remplace sans toucher à ce
 * code, comme sa licence LGPL le demande. D'après wasm-media-encoders 0.7.0,
 * © 2020-2024 arseneyr, licence MIT (public/lame/NOTICES.txt).
 */
export interface SongEncoder {
  configure(options: { sampleRate: number; channels: 2; bitrate: number }): void;
  /** Le tampon rendu appartient à l'encodeur : le copier avant l'appel suivant. */
  encode(samples: readonly Float32Array[]): Uint8Array<ArrayBuffer>;
  finalize(): Uint8Array<ArrayBuffer>;
}

interface LameExports {
  memory: WebAssembly.Memory & { readonly buffer: ArrayBuffer };
  _initialize(): void;
  malloc(size: number): number;
  free(pointer: number): void;
  enc_init(parameters: number): number;
  enc_get_pcm(encoder: number, samples: number): number;
  enc_get_out_buf(encoder: number): number;
  enc_encode(encoder: number, samples: number): number;
  enc_flush(encoder: number): number;
}

export async function openLame(module: BufferSource): Promise<SongEncoder> {
  const { instance } = await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: { proc_exit(code: number) { throw new Error(`LAME stopped (${code})`); } },
    env: { emscripten_notify_memory_growth() {} },
  });
  const lame = instance.exports as unknown as LameExports;
  lame._initialize();
  let encoder = 0;
  const written = (bytes: number) => {
    if (bytes < 0) throw new Error(`LAME error (${bytes})`);
    return new Uint8Array(lame.memory.buffer, lame.enc_get_out_buf(encoder), bytes);
  };
  return {
    configure({ sampleRate, channels, bitrate }) {
      // voies, cadence, débit constant, qualité variable (aucune), cadence de sortie (la même)
      const at = lame.malloc(20);
      new Int32Array(lame.memory.buffer, at, 5).set([channels, sampleRate, bitrate, 0, 0]);
      new Float32Array(lame.memory.buffer, at, 5)[3] = -1;
      encoder = lame.enc_init(at);
      lame.free(at);
      if (encoder === 0) throw new Error("LAME refused these settings");
    },
    encode(samples) {
      const at = lame.enc_get_pcm(encoder, samples[0].length);
      if (at === 0) throw new Error("LAME is out of memory");
      const voices = Uint32Array.from(new Uint32Array(lame.memory.buffer, at, 2));
      voices.forEach((voice, i) => new Float32Array(lame.memory.buffer, voice, samples[i].length).set(samples[i]));
      return written(lame.enc_encode(encoder, samples[0].length));
    },
    finalize: () => written(lame.enc_flush(encoder)),
  };
}
