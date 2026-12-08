"use client";

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from "react";

const Icon = ({ d, size = 20 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const CLOSE = "M18 6 6 18M6 6l12 12";
const PREV = "m15 18-6-6 6-6";
const NEXT = "m9 18 6-6-6-6";
const GRID = "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z";

/** Hero + thumbnails grid on desktop, swipeable strip on mobile, fullscreen lightbox on click. */
export function PhotoGallery({ images, title }: { images: string[]; title: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [stripIndex, setStripIndex] = useState(0);
  const count = images.length;

  const open = useCallback((start: number) => {
    setIndex(start);
    dialogRef.current?.showModal();
  }, []);

  const step = useCallback((delta: number) => setIndex((current) => (current + delta + count) % count), [count]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!dialogRef.current?.open || count <= 1) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        step(1);
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        step(-1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, step]);

  function onStripScroll() {
    const strip = stripRef.current;
    if (strip && strip.clientWidth > 0) {
      const next = Math.round(strip.scrollLeft / strip.clientWidth);
      setStripIndex(Math.max(0, Math.min(count - 1, next)));
    }
  }

  if (count === 0) return null;

  const visible = images.slice(0, count >= 5 ? 5 : count >= 3 ? 3 : count);

  return (
    <>
      {/* Mobile: swipeable strip */}
      <div className="relative sm:hidden">
        <div ref={stripRef} onScroll={onStripScroll} className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]">
          {images.map((src, imageIndex) => (
            <button key={src + imageIndex} type="button" onClick={() => open(imageIndex)} className="aspect-[4/3] w-full shrink-0 snap-center bg-slate-100" aria-label={`Ver foto ${imageIndex + 1} de ${count}`}>
              <img src={src} alt={imageIndex === 0 ? title : ""} loading={imageIndex === 0 ? "eager" : "lazy"} decoding="async" className="size-full object-cover" />
            </button>
          ))}
        </div>
        {count > 1 && (
          <span className="pointer-events-none absolute right-3 bottom-3 rounded-md bg-slate-900/75 px-2 py-0.5 text-xs font-semibold text-white tabular-nums">
            {stripIndex + 1} / {count}
          </span>
        )}
      </div>

      {/* Desktop: hero + thumbnails grid */}
      <div className="relative hidden sm:block">
        <div className={`grid gap-2 overflow-hidden ${count >= 3 ? "h-[420px] grid-cols-4 grid-rows-2 lg:h-[460px]" : "h-[440px] grid-cols-2"}`}>
          {visible.map((src, imageIndex) => {
            const isHero = imageIndex === 0;
            const span = count >= 3 ? (isHero ? "col-span-2 row-span-2" : count === 3 ? "col-span-2" : "") : count === 1 ? "col-span-2" : "";
            return (
              <button key={src + imageIndex} type="button" onClick={() => open(imageIndex)} className={`group relative overflow-hidden bg-slate-100 ${span}`} aria-label={`Ver foto ${imageIndex + 1} de ${count}`}>
                <img src={src} alt={isHero ? title : ""} loading={isHero ? "eager" : "lazy"} decoding="async" className="size-full object-cover transition-[filter] duration-200 group-hover:brightness-90" />
              </button>
            );
          })}
        </div>
        {count > 1 && (
          <button type="button" onClick={() => open(0)} className="absolute right-4 bottom-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 shadow-md transition hover:bg-slate-50">
            <Icon d={GRID} size={16} /> Ver las {count} fotos
          </button>
        )}
      </div>

      <dialog
        ref={dialogRef}
        aria-label={`Fotos de ${title}`}
        className="m-0 h-dvh max-h-none w-screen max-w-none bg-slate-950 p-0 text-white backdrop:bg-slate-950/90"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between px-4">
            <span className="text-sm text-white/80 tabular-nums">{index + 1} / {count}</span>
            <button type="button" onClick={() => dialogRef.current?.close()} className="grid size-10 place-items-center rounded-full hover:bg-white/10" aria-label="Cerrar fotos" autoFocus>
              <Icon d={CLOSE} size={22} />
            </button>
          </div>
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16"
            onClick={(event) => { if (event.target === event.currentTarget) dialogRef.current?.close(); }}
          >
            <img key={images[index]} src={images[index]} alt={`${title}, foto ${index + 1} de ${count}`} className="max-h-full max-w-full object-contain" />
            {count > 1 && (
              <>
                <button type="button" onClick={() => step(-1)} className="absolute top-1/2 left-2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 hover:bg-white/20 sm:left-4" aria-label="Foto anterior"><Icon d={PREV} size={24} /></button>
                <button type="button" onClick={() => step(1)} className="absolute top-1/2 right-2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 hover:bg-white/20 sm:right-4" aria-label="Foto siguiente"><Icon d={NEXT} size={24} /></button>
              </>
            )}
          </div>
          {count > 1 && (
            <div className="flex shrink-0 gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
              {images.map((src, imageIndex) => (
                <button
                  key={src + imageIndex} type="button" onClick={() => setIndex(imageIndex)}
                  aria-label={`Ir a la foto ${imageIndex + 1}`} aria-current={imageIndex === index}
                  className={`h-14 w-20 shrink-0 overflow-hidden rounded-md border-2 transition-opacity ${imageIndex === index ? "border-emerald-400 opacity-100" : "border-transparent opacity-60 hover:opacity-100"}`}
                >
                  <img src={src} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      </dialog>
    </>
  );
}
