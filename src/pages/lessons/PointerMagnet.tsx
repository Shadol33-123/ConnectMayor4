import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '@/components/ui/Button';
import { completeLesson } from '@/lib/progress';
import { supabase } from '@/lib/supabaseClient';

type Props = { lessonId: string };

export default function PointerMagnet({ lessonId }: Props) {
  const [phase, setPhase] = useState<'intro'|'running'|'done'>('intro');
  const [holdSec, setHoldSec] = useState(0); // seconds cursor kept inside target
  const [requiredHold] = useState(10); // need to keep inside for 10s
  const [errorsCount, setErrorsCount] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [animState, setAnimState] = useState<'idle'|'success'|'fail'>('idle');
  const [claiming, setClaiming] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const posRef = useRef({ x: 0, y: 0 });
  const targetElRef = useRef<HTMLElement | null>(null);
  // target radius (px) — reducido pero visible
  const [targetRadius] = useState(32);
  // velocity px per second (medium -> slightly faster)
  const velRef = useRef({ x: 100, y: 76 });
  const rafRef = useRef<number | null>(null);
  const [cooldownMs] = useState(3000);
  const insideRef = useRef(false);
  const exitTimeoutRef = useRef<number | null>(null);
  const tickRef = useRef<number | null>(null);
  const cursorRef = useRef<{x:number,y:number} | null>(null);
  const navigate = useNavigate();

  // small WebAudio helper (same pattern as ClickTrainer)
  const playTone = (freq: number, dur = 0.1) => {
    try {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.value = 0.0001;
      o.connect(g);
      g.connect(ctx.destination);
      const now = ctx.currentTime;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
      o.start(now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.stop(now + dur + 0.02);
      setTimeout(()=>{ try { ctx.close(); } catch{} }, (dur+0.05)*1000);
    } catch (err) {
      // ignore
    }
  };

  // No timer in tutorial version

  const start = () => {
    setPhase('running');
    setHoldSec(0);
  setErrorsCount(0);
    setFeedback(null);
    setCompleted(false);
  };

  // move target randomly inside area
  const moveTargetRandom = (rect?: DOMRect) => {
    try {
      if (!rect) return setPos({ x: 0, y: 0 });
      const maxX = Math.max(40, Math.floor(rect.width/2) - 40);
      const maxY = Math.max(40, Math.floor(rect.height/2) - 40);
      const nx = Math.floor(Math.random() * (maxX*2) - maxX);
      const ny = Math.floor(Math.random() * (maxY*2) - maxY);
      setPos({ x: nx, y: ny });
      posRef.current = { x: nx, y: ny };
      // randomize initial velocity direction
      velRef.current = { x: (Math.random() > 0.5 ? 1 : -1) * (30 + Math.random()*40), y: (Math.random() > 0.5 ? 1 : -1) * (20 + Math.random()*30) };
    } catch { setPos({ x: 0, y: 0 }); }
  };

  // animation loop: move target slowly and bounce on edges
  const startAnimation = (areaEl: HTMLElement) => {
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(60, now - last) / 1000; // cap dt
      last = now;
      const rect = areaEl.getBoundingClientRect();
      // center coords
      const halfW = rect.width/2;
      const halfH = rect.height/2;
      // read mutable ref to avoid closure staleness
      let nx = posRef.current.x + velRef.current.x * dt;
      let ny = posRef.current.y + velRef.current.y * dt;
      // bounds considering target radius
      const minX = -Math.floor(halfW - targetRadius - 8);
      const maxX = Math.floor(halfW - targetRadius - 8);
      const minY = -Math.floor(halfH - targetRadius - 8);
      const maxY = Math.floor(halfH - targetRadius - 8);
      if (nx < minX) { nx = minX; velRef.current.x = Math.abs(velRef.current.x); }
      if (nx > maxX) { nx = maxX; velRef.current.x = -Math.abs(velRef.current.x); }
      if (ny < minY) { ny = minY; velRef.current.y = Math.abs(velRef.current.y); }
      if (ny > maxY) { ny = maxY; velRef.current.y = -Math.abs(velRef.current.y); }
      const rounded = { x: Math.round(nx), y: Math.round(ny) };
      posRef.current = rounded;
      setPos(rounded);
      // if we have a recent cursor position, evaluate containment so stationary cursor can be detected
      if (cursorRef.current) evaluateCursor(cursorRef.current.x, cursorRef.current.y, areaEl);
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  };

  // central detection function: given client coords, decide inside/outside
  const evaluateCursor = (clientX: number, clientY: number, areaEl?: HTMLElement) => {
    const el = areaEl || document.querySelector('[data-pointer-area]') as HTMLElement | null;
    const targetEl = targetElRef.current || (el ? el.querySelector('[data-pointer-target]') as HTMLElement | null : null);
    if (!el || !targetEl) return;
    // compute center of target element directly for robust detection
    const tRect = targetEl.getBoundingClientRect();
    const cx = tRect.left + tRect.width/2;
    const cy = tRect.top + tRect.height/2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.sqrt(dx*dx + dy*dy);
    const inside = dist <= Math.max(tRect.width, tRect.height) / 2 + 1; // small tolerance

    if (inside) {
      if (exitTimeoutRef.current) { window.clearTimeout(exitTimeoutRef.current); exitTimeoutRef.current = null; }
      if (!insideRef.current) {
        insideRef.current = true;
        setAnimState('success');
        try { playTone(880, 0.06); } catch {}
      }
      if (!tickRef.current) {
        tickRef.current = window.setInterval(()=> setHoldSec(h => h + 1), 1000);
      }
    } else {
      if (exitTimeoutRef.current == null) {
        exitTimeoutRef.current = window.setTimeout(()=> {
          exitTimeoutRef.current = null;
          if (!insideRef.current) {
            try { playTone(220, 0.12); } catch {}
            setErrorsCount(n => n + 1);
            setFeedback('Saliste del área — intenta mantenerte dentro');
            setTimeout(()=> setFeedback(null),900);
            setAnimState('fail');
            setTimeout(()=> setAnimState('idle'),400);
          }
        }, cooldownMs);
      }
      if (tickRef.current) { window.clearInterval(tickRef.current); tickRef.current = null; }
      insideRef.current = false;
    }
  };

  // pointer move handler: store last cursor position and evaluate
  const handlePointerMove = (e: React.PointerEvent) => {
    if (phase !== 'running') return;
    cursorRef.current = { x: e.clientX, y: e.clientY };
    evaluateCursor(e.clientX, e.clientY, e.currentTarget as HTMLElement);
  };

  useEffect(()=>{
    if (holdSec >= requiredHold) setPhase('done');
  },[holdSec,requiredHold]);

  // start/stop animation when entering/exiting running phase
  useEffect(()=>{
    const onResize = () => { const e = document.querySelector('[data-pointer-area]') as HTMLElement | null; if (e) moveTargetRandom(e.getBoundingClientRect()); };
    window.addEventListener('resize', onResize);

    if (phase === 'running') {
      const el = document.querySelector('[data-pointer-area]') as HTMLElement | null;
      if (el) {
        moveTargetRandom(el.getBoundingClientRect());
        startAnimation(el);
      }
    } else {
      // leave running: cancel animation and clear timers
      if (rafRef.current) { window.cancelAnimationFrame(rafRef.current); rafRef.current = null; }
      if (tickRef.current) { window.clearInterval(tickRef.current); tickRef.current = null; }
      if (exitTimeoutRef.current) { window.clearTimeout(exitTimeoutRef.current); exitTimeoutRef.current = null; }
    }

    return ()=> {
      window.removeEventListener('resize', onResize);
      if (rafRef.current) { window.cancelAnimationFrame(rafRef.current); rafRef.current = null; }
      if (tickRef.current) { window.clearInterval(tickRef.current); tickRef.current = null; }
      if (exitTimeoutRef.current) { window.clearTimeout(exitTimeoutRef.current); exitTimeoutRef.current = null; }
    };
  },[phase]);

  // debug overlay (enabled with ?debug=1)
  const debug = typeof window !== 'undefined' && window.location.search.includes('debug=1');

  const claim = async () => {
    setClaiming(true);
    try {
      await completeLesson(lessonId);
      setCompleted(true);
      const { data: current } = await supabase.from('lessons').select('unit_id, order_index').eq('id', lessonId).single();
      if (current?.unit_id) {
        const { data: next } = await supabase.from('lessons').select('id').eq('unit_id', current.unit_id).gt('order_index', current.order_index).order('order_index', { ascending: true }).limit(1).single();
        if (next?.id) setTimeout(()=> { (window as any).__navigateToNext?.(next.id) || window.location.assign(`/lessons/${next.id}`); }, 700);
      }
    } catch (err: any) { setFeedback(err?.message || 'Error al registrar XP.'); }
    finally { setClaiming(false); }
  };

  if (phase === 'intro') {
    return (
      <div className="p-6 max-w-3xl mx-auto text-center">
        <div className="bg-gradient-to-r from-emerald-400 to-green-500 text-white rounded-2xl p-6 shadow-md">
          <h2 className="text-2xl font-extrabold mb-2">Moviendo el Puntero (El Imán)</h2>
          <p className="mb-4 opacity-90">Teoría: el puntero se mueve con el ratón. Ejercicio: sigue el círculo y mantén el puntero encima por {requiredHold} segundos. Sin temporizador ni intentos: solo se cuentan los errores al salir.</p>
          <div className="flex items-center justify-center gap-3">
            <Button onClick={start}>Comenzar</Button>
            <Button className="bg-blue-600 text-white hover:bg-blue-700 focus:ring-blue-400" onClick={()=>navigate('/lessons')}>Volver a lecciones</Button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'done') return (
    <div className="p-6 max-w-2xl mx-auto text-center">
      <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-6">
        <h2 className="text-2xl font-bold mb-2 text-emerald-800">¡Completado!</h2>
        <p className="mb-2">Has mantenido el puntero sobre el objetivo por {requiredHold} segundos. ¡Buen trabajo!</p>
        <p className="mb-2 text-sm text-slate-600">Al reclamar, se enviará la ID de la lección para registrar la XP: <code className="bg-white px-2 py-1 rounded text-xs">{lessonId}</code></p>
        <div className="flex items-center justify-center gap-3 mt-3">
          <Button onClick={claim} disabled={claiming}>{claiming ? 'Registrando...' : 'Reclamar XP'}</Button>
          <Button variant="ghost" onClick={()=>setPhase('intro')}>Volver</Button>
        </div>
        {feedback && <div className="mt-3 text-red-600">{feedback}</div>}
        {completed && <div className="mt-3 text-green-600">XP registrada. Puedes volver al inicio.</div>}
      </div>
    </div>
  );

  // running UI
  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4">
  <div>Objetivo: {holdSec} / {requiredHold}s</div>
  <div>Errores: <strong>{errorsCount}</strong></div>
      </div>

      <div className="mb-4 p-4 bg-slate-50 rounded">
  <div className="mb-3 text-sm text-slate-600">Mantén el cursor dentro del círculo durante {requiredHold} segundos continuos. Si sales, tras {cooldownMs/1000}s se registrará un error (sin expulsarte).</div>
        <div className="flex items-center justify-center mb-2">
          <div className={`px-3 py-1 rounded-full text-sm font-semibold ${holdSec < requiredHold ? 'bg-slate-200 text-slate-800' : 'bg-emerald-500 text-white'}`}>Progreso: {holdSec}s</div>
        </div>

        <div
          data-pointer-area
          onPointerMove={handlePointerMove}
          className="mx-auto mt-6 rounded-lg bg-white shadow-inner border border-slate-200"
          style={{ width: '80%', height: 360, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'crosshair' }}
        >
          <div className="relative w-full h-full flex items-center justify-center">
              <div
                data-pointer-target
                ref={el => targetElRef.current = el}
                className={`w-16 h-16 rounded-full shadow-lg transform transition-all duration-300 ${animState === 'success' ? 'scale-105' : ''} ${animState === 'fail' ? 'opacity-60' : ''}`}
                style={{
                  background: '#f97316',
                  transform: `translate(${pos.x}px, ${pos.y}px)`
                }}
              />
              <div className="absolute text-xs bottom-3 right-3 text-slate-500">Errores: {errorsCount}</div>
              { debug && (
                <div className="absolute top-3 left-3 bg-white/90 p-2 rounded text-xs text-slate-700 shadow">
                  <div>pos: {posRef.current.x}, {posRef.current.y}</div>
                  <div>vel: {Math.round(velRef.current.x)},{Math.round(velRef.current.y)}</div>
                </div>
              ) }
          </div>
        </div>

        {feedback && <div className="mt-2 text-sm text-amber-700">{feedback}</div>}

  {/* sin bloqueo ni reintentos en modo tutorial */}

      </div>

  <div className="text-xs text-slate-500">Consejo: mantén el cursor estable y no salgas del círculo. Solo se registran errores.</div>
    </div>
  );
}
