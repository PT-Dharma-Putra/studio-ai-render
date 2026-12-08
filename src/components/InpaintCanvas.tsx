'use client';
import React, { useRef, useState } from 'react';
import { Stage, Layer, Image as KonvaImage, Line, Rect } from 'react-konva';
import useImage from 'use-image';

interface Props {
  imageUrl: string;
  onGenerateRevision: (maskBlob: Blob) => void;
  isProcessing: boolean;
}

export default function InpaintCanvas({ imageUrl, onGenerateRevision, isProcessing }: Props) {
  const [bgImage] = useImage(imageUrl, 'anonymous');
  const [lines, setLines] = useState<number[][]>([]);
  const [brushSize, setBrushSize] = useState(30);
  const isDrawing = useRef(false);
  const exportStageRef = useRef<any>(null);

  const handleMouseDown = (e: any) => {
    isDrawing.current = true;
    const pos = e.target.getStage().getPointerPosition();
    setLines([...lines, [pos.x, pos.y]]);
  };

  const handleMouseMove = (e: any) => {
    if (!isDrawing.current) return;
    const stage = e.target.getStage();
    const point = stage.getPointerPosition();
    const lastLine = lines[lines.length - 1].concat([point.x, point.y]);
    setLines([...lines.slice(0, -1), lastLine]);
  };

  const handleMouseUp = () => {
    isDrawing.current = false;
  };

  const handleExport = async () => {
    if (lines.length === 0) return alert('Coret area yang ingin direvisi terlebih dahulu.');
    const dataUrl = exportStageRef.current.toDataURL({ pixelRatio: 1 });
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    onGenerateRevision(blob);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-600">
        <span>Coret area gambar yang ingin diubah/ditambah objek:</span>
        <div className="flex items-center gap-2">
          <span>Ukuran Kuas:</span>
          <input
            type="range"
            min="10"
            max="70"
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
          />
        </div>
      </div>

      {/* Kanvas Interaktif */}
      <div className="border-2 border-dashed border-slate-300 rounded-lg overflow-hidden bg-slate-900 flex justify-center">
        <Stage
          width={768}
          height={512}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          className="cursor-crosshair"
        >
          <Layer>
            {bgImage && <KonvaImage image={bgImage} width={768} height={512} />}
          </Layer>
          <Layer opacity={0.65}>
            {lines.map((line, i) => (
              <Line
                key={i}
                points={line}
                stroke="#ef4444"
                strokeWidth={brushSize}
                tension={0.5}
                lineCap="round"
              />
            ))}
          </Layer>
        </Stage>
      </div>

      {/* Kanvas Tersembunyi untuk Export Mask Hitam-Putih ComfyUI */}
      <div className="hidden">
        <Stage width={768} height={512} ref={exportStageRef}>
          <Layer>
            <Rect x={0} y={0} width={768} height={512} fill="#000000" />
            {lines.map((line, i) => (
              <Line
                key={i}
                points={line}
                stroke="#ffffff"
                strokeWidth={brushSize}
                tension={0.5}
                lineCap="round"
              />
            ))}
          </Layer>
        </Stage>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setLines([])}
          className="px-3 py-2 bg-slate-200 hover:bg-slate-300 rounded-md text-sm font-medium"
        >
          Reset Coretan
        </button>
        <button
          type="button"
          disabled={isProcessing}
          onClick={handleExport}
          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-sm font-medium disabled:opacity-50"
        >
          {isProcessing ? 'Memproses Revisi...' : 'Render Revisi Area Ini'}
        </button>
      </div>
    </div>
  );
}