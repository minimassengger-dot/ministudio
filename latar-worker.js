/* MiniStudio — mesin hapus latar (onnxruntime-web) di Web Worker, supaya layar tidak macet. */
importScripts('ort.wasm.min.js?v=1.31.1');

let sesi = null;

self.onmessage = async (ev) => {
  const p = ev.data;
  try {
    if (p.aksi === 'siap') {
      ort.env.wasm.wasmPaths = self.location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmBinary = p.mesin;
      sesi = await ort.InferenceSession.create(new Uint8Array(p.model), { executionProviders: ['wasm'] });
      self.postMessage({ siap: true });
    } else if (p.aksi === 'jalan') {
      const t = new ort.Tensor('float32', p.inp, [1, 3, 1024, 1024]);
      const keluar = await sesi.run({ [sesi.inputNames[0]]: t });
      const hasil = Float32Array.from(keluar[sesi.outputNames[0]].data);
      self.postMessage({ hasil: hasil }, [hasil.buffer]);
    }
  } catch (e) {
    self.postMessage({ gagal: (e && e.message) || String(e) });
  }
};
