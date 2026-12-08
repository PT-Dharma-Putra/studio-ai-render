'use client';
import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { getPdfPageCount, convertPdfPageToBlob } from '@/lib/pdfToPng';
import { buildComfyWorkflow } from '@/lib/workflowTemplate';

const InpaintCanvas = dynamic(() => import('@/components/InpaintCanvas'), { ssr: false });

const LIGHTING_PRESETS = [
  { label: 'Natural Daylight (Siang Cerah)', prompt: 'bright natural sunlight streaming through windows, soft shadows, warm oak and teak wood texture, clean modern interior' },
  { label: 'Warm Evening (Hangat & Cozy)', prompt: 'warm cozy evening interior, 3000K hidden LED cove lighting, ambient warm lamps, rich wood grain, luxury atmosphere' },
  { label: 'Hospital / Commercial Bright', prompt: 'clean bright commercial interior, balanced neutral white lighting 4500K, hygienic modern surfaces, sharp architectural details' },
  { label: 'Studio Softbox (Katalog Produk)', prompt: 'soft studio lighting, neutral minimalist backdrop, crisp product edges, realistic fabric and wood texture' },
];

export default function StudioRenderApp() {
  // PIN Proteksi Sederhana
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');

  // State Server Colab
  const [colabUrl, setColabUrl] = useState('');
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);

  // State PDF & Gambar
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedPage, setSelectedPage] = useState(1);
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [sourcePreview, setSourcePreview] = useState<string>('');

  // State Pengaturan Render
  const [selectedPreset, setSelectedPreset] = useState(0);
  const [customPrompt, setCustomPrompt] = useState('');
  const [controlStrength, setControlStrength] = useState(0.85);
  const [isRendering, setIsRendering] = useState(false);

  // State Hasil & Mode Revisi
  const [renderedUrl, setRenderedUrl] = useState<string>('');
  const [revisionMode, setRevisionMode] = useState(false);
  const [revisionPrompt, setRevisionPrompt] = useState('');

  useEffect(() => {
    const savedUrl = localStorage.getItem('studio_colab_url');
    if (savedUrl) {
      setColabUrl(savedUrl);
      checkServerStatus(savedUrl);
    }
    if (sessionStorage.getItem('studio_unlocked') === 'true') {
      setUnlocked(true);
    }
  }, []);

  const checkServerStatus = async (url: string) => {
    if (!url) return;
    try {
      const cleanUrl = url.replace(/\/$/, '');
      const res = await fetch(`${cleanUrl}/system_stats`);
      setServerOnline(res.ok);
    } catch {
      setServerOnline(false);
    }
  };

  const handleSaveUrl = (val: string) => {
    const clean = val.trim().replace(/\/$/, '');
    setColabUrl(clean);
    localStorage.setItem('studio_colab_url', clean);
    checkServerStatus(clean);
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfFile(file);
    const pages = await getPdfPageCount(file);
    setTotalPages(pages);
    setSelectedPage(1);
    const { blob, dataUrl } = await convertPdfPageToBlob(file, 1);
    setSourceBlob(blob);
    setSourcePreview(dataUrl);
    setRenderedUrl('');
    setRevisionMode(false);
  };

  const handlePageChange = async (page: number) => {
    if (!pdfFile) return;
    setSelectedPage(page);
    const { blob, dataUrl } = await convertPdfPageToBlob(pdfFile, page);
    setSourceBlob(blob);
    setSourcePreview(dataUrl);
  };

  const uploadToComfy = async (blob: Blob, filename: string) => {
    const formData = new FormData();
    formData.append('image', blob, filename);
    formData.append('overwrite', 'true');
    const res = await fetch(`${colabUrl}/upload/image`, { method: 'POST', body: formData });
    const data = await res.json();
    return data.name;
  };

  const pollResult = async (promptId: string) => {
    while (true) {
      await new Promise((r) => setTimeout(r, 2500));
      const res = await fetch(`${colabUrl}/history/${promptId}`);
      const history = await res.json();
      if (history[promptId]?.outputs?.['12']?.images?.[0]) {
        const img = history[promptId].outputs['12'].images[0];
        return `${colabUrl}/view?filename=${img.filename}&subfolder=${img.subfolder}&type=${img.type}`;
      }
    }
  };

  const handleRender = async () => {
    if (!sourceBlob || !colabUrl) return alert('Pastikan URL Colab terisi dan PDF sudah diunggah.');
    setIsRendering(true);
    setRevisionMode(false);
    try {
      const uploadedName = await uploadToComfy(sourceBlob, 'design_input.png');
      const fullPrompt = `${LIGHTING_PRESETS[selectedPreset].prompt}, ${customPrompt}`;
      const workflow = buildComfyWorkflow({
        imageName: uploadedName,
        prompt: fullPrompt,
        controlStrength,
        isInpaint: false,
      });

      const res = await fetch(`${colabUrl}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: workflow }),
      });
      const { prompt_id } = await res.json();
      const resultImageUrl = await pollResult(prompt_id);
      setRenderedUrl(resultImageUrl);
    } catch (err) {
      alert('Gagal merender. Pastikan server Colab masih aktif.');
    } finally {
      setIsRendering(false);
    }
  };

  const handleRevisionRender = async (maskBlob: Blob) => {
    if (!renderedUrl || !revisionPrompt) return alert('Isi instruksi revisi/objek yang ingin ditambahkan.');
    setIsRendering(true);
    try {
      const currentImgRes = await fetch(renderedUrl);
      const currentImgBlob = await currentImgRes.blob();

      const baseName = await uploadToComfy(currentImgBlob, 'render_base.png');
      const maskName = await uploadToComfy(maskBlob, 'render_mask.png');

      const workflow = buildComfyWorkflow({
        imageName: baseName,
        maskName: maskName,
        prompt: revisionPrompt,
        controlStrength: 0.45,
        isInpaint: true,
      });

      const res = await fetch(`${colabUrl}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: workflow }),
      });
      const { prompt_id } = await res.json();
      const updatedImageUrl = await pollResult(prompt_id);
      setRenderedUrl(updatedImageUrl);
      setRevisionMode(false);
      setRevisionPrompt('');
    } catch {
      alert('Gagal memproses revisi.');
    } finally {
      setIsRendering(false);
    }
  };

  if (!unlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <div className="bg-white p-6 rounded-xl shadow-md w-full max-w-sm space-y-4">
          <h1 className="text-lg font-bold text-slate-800">Studio AI Render Access</h1>
          <input
            type="password"
            placeholder="Masukkan PIN Studio (Default: 1234)"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            className="w-full border rounded-md px-3 py-2 text-sm"
          />
          <button
            onClick={() => {
              if (pinInput === '1234') {
                setUnlocked(true);
                sessionStorage.setItem('studio_unlocked', 'true');
              } else alert('PIN salah');
            }}
            className="w-full bg-slate-900 text-white py-2 rounded-md text-sm font-medium"
          >
            Masuk Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header & Status Server */}
        <div className="bg-white p-4 rounded-xl shadow-sm border flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold">Studio AI 3D Renderer</h1>
            <p className="text-xs text-slate-500">Konversi PDF Desain 3D ke Visual Presentasi Klien</p>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="text"
              placeholder="Tempel URL trycloudflare.com dari Colab..."
              value={colabUrl}
              onChange={(e) => handleSaveUrl(e.target.value)}
              className="border rounded-md px-3 py-1.5 text-sm w-80"
            />
            <span
              className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                serverOnline ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
              }`}
            >
              {serverOnline ? '● Server AI Online' : '● Server Offline'}
            </span>
          </div>
        </div>

        {/* Main Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Panel Kontrol Kiri */}
          <div className="lg:col-span-4 bg-white p-5 rounded-xl shadow-sm border space-y-5">
            <div>
              <label className="block text-sm font-semibold mb-1">1. Upload File PDF Desain 3D</label>
              <input type="file" accept="application/pdf" onChange={handlePdfUpload} className="text-sm w-full" />
              {totalPages > 1 && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-xs">Halaman PDF:</span>
                  <select
                    value={selectedPage}
                    onChange={(e) => handlePageChange(Number(e.target.value))}
                    className="border rounded px-2 py-1 text-xs"
                  >
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                      <option key={p} value={p}>Halaman {p}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1">2. Suasana & Pencahayaan</label>
              <select
                value={selectedPreset}
                onChange={(e) => setSelectedPreset(Number(e.target.value))}
                className="w-full border rounded-md p-2 text-sm"
              >
                {LIGHTING_PRESETS.map((p, idx) => (
                  <option key={idx} value={idx}>{p.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1">3. Detail Material Tambahan (Opsional)</label>
              <textarea
                rows={2}
                placeholder="Contoh: HPL motif kayu jati muda, lantai granit krem, sofa kain abu-abu..."
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                className="w-full border rounded-md p-2 text-sm"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold mb-1">
                <span>4. Pengunci Garis Desain (Fidelity)</span>
                <span>{Math.round(controlStrength * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="1.0"
                step="0.05"
                value={controlStrength}
                onChange={(e) => setControlStrength(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <button
              onClick={handleRender}
              disabled={isRendering || !sourceBlob}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold text-sm disabled:opacity-50"
            >
              {isRendering ? 'Sedang Merender (±25 detik)...' : 'Generate Render Kualitas Tinggi'}
            </button>
          </div>

          {/* Panel Preview & Revisi Kanan */}
          <div className="lg:col-span-8 bg-white p-5 rounded-xl shadow-sm border space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="font-semibold text-sm">Preview & Hasil Render</h2>
              {renderedUrl && (
                <div className="flex gap-2">
                  <button
                    onClick={() => setRevisionMode(!revisionMode)}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-md text-xs font-semibold"
                  >
                    {revisionMode ? 'Batal Revisi' : '✎ Revisi / Tambah Objek'}
                  </button>
                  <a
                    href={renderedUrl}
                    download="Hasil_Render_Klien.png"
                    target="_blank"
                    className="px-3 py-1.5 bg-slate-900 text-white rounded-md text-xs font-semibold"
                  >
                    Download Gambar
                  </a>
                </div>
              )}
            </div>

            {/* Mode Revisi Inpainting */}
            {revisionMode && renderedUrl ? (
              <div className="space-y-3">
                <input
                  type="text"
                  placeholder="Ketik objek yang ingin ditambah/diubah di area coretan (misal: tambah vas bunga keramik dan lampu meja)..."
                  value={revisionPrompt}
                  onChange={(e) => setRevisionPrompt(e.target.value)}
                  className="w-full border rounded-md px-3 py-2 text-sm"
                />
                <InpaintCanvas
                  imageUrl={renderedUrl}
                  onGenerateRevision={handleRevisionRender}
                  isProcessing={isRendering}
                />
              </div>
            ) : (
              /* Tampilan Perbandingan PDF Asli vs Hasil Render */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-500 mb-1">Input PDF 3D Asli</p>
                  {sourcePreview ? (
                    <img src={sourcePreview} alt="PDF Input" className="w-full rounded-lg border" />
                  ) : (
                    <div className="h-64 bg-slate-100 rounded-lg flex items-center justify-center text-xs text-slate-400">
                      Belum ada PDF diunggah
                    </div>
                  )}
                </div>

                <div>
                  <p className="text-xs font-medium text-slate-500 mb-1">Hasil AI Render</p>
                  {renderedUrl ? (
                    <img src={renderedUrl} alt="Rendered Output" className="w-full rounded-lg border shadow-sm" />
                  ) : (
                    <div className="h-64 bg-slate-100 rounded-lg flex items-center justify-center text-xs text-slate-400">
                      Hasil render akan muncul di sini
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}