import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '@/components/ui/Button';
import { completeLesson } from '@/lib/progress';
import { supabase } from '@/lib/supabaseClient';

type Props = { lessonId: string };

export default function ClickTrainer({ lessonId }: Props) {
  const LONG_PRESS_MS = 1000; // ~1s to consider as right click on touch or mouse-hold
  const [phase, setPhase] = useState<'intro'|'running'|'done'>('intro');
  const [points, setPoints] = useState(0);
  const [pos, setPos] = useState({ x: 0, y: 0 }); // position in px relative center
  const [ripples, setRipples] = useState<Array<{id:number,left:number,top:number}>>([]);
  const [targetCount] = useState(15); // target clicks to win
  const [errorsCount, setErrorsCount] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [animState, setAnimState] = useState<'idle'|'success'|'fail'>('idle');
  const [claiming, setClaiming] = useState(false);
  const [completed, setCompleted] = useState(false);
  const navigate = useNavigate();
  const areaRef = useRef<HTMLDivElement>(null);
  const downDataRef = useRef<{ rect: DOMRect; clientX: number; clientY: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const consumedRef = useRef(false);
  const [areaWarn, setAreaWarn] = useState(false);

  // small WebAudio helper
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

  // Count an error if the user clicks/taps outside the play area while running
  useEffect(() => {
    const onDocPointer = (e: PointerEvent) => {
      if (phase !== 'running') return;
      const area = areaRef.current;
      if (!area) return;
      if (area.contains(e.target as Node)) return; // inside area -> handled elsewhere
      // Only consider primary/secondary mouse buttons; touch/pen are fine (button is 0)
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      setAnimState('fail');
      try { if (navigator.vibrate) navigator.vibrate(25); } catch {}
      setErrorsCount(n => n + 1);
      setFeedback('Fuera del cuadro — inténtalo dentro');
      setTimeout(() => setFeedback(null), 900);
      setAreaWarn(true);
      setTimeout(() => setAreaWarn(false), 500);
    };
    window.addEventListener('pointerdown', onDocPointer, true);
    return () => window.removeEventListener('pointerdown', onDocPointer, true);
  }, [phase]);

  // helper to process an attempt using given coordinates and rect
  const performAttempt = (usedRight: boolean, clientX: number, clientY: number, rect: DOMRect) => {
    // ripple at provided coords
    try {
      const left = Math.round(clientX - rect.left - rect.width / 2);
      const top = Math.round(clientY - rect.top - rect.height / 2);
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setRipples(r => [...r, { id, left, top }]);
      setTimeout(() => setRipples(r => r.filter(x => x.id !== id)), 700);
    } catch {}

    const expectRight = (points % 2) === 1;
    if (expectRight === usedRight) {
      setPoints(p => p + 1);
      setAnimState('success');
      setFeedback('Buen click');
      try { playTone(880, 0.06); if (navigator.vibrate) navigator.vibrate(50); } catch {}
      try {
        const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
        const maxX = Math.min(160, Math.max(40, Math.floor(rect.width / 2) - 40));
        const maxY = Math.min(160, Math.max(40, Math.floor(rect.height / 2) - 40));
        const nextX = clamp(Math.floor(Math.random() * (maxX * 2) - maxX), maxX);
        const nextY = clamp(Math.floor(Math.random() * (maxY * 2) - maxY), maxY);
        setPos({ x: nextX, y: nextY });
      } catch {
        const nextX = Math.floor(Math.random() * 320 - 160);
        const nextY = Math.floor(Math.random() * 320 - 160);
        setPos({ x: nextX, y: nextY });
      }
      setTimeout(() => { setAnimState('idle'); setFeedback(null); }, 500);
    } else {
      setAnimState('fail');
      try { playTone(220, 0.1); if (navigator.vibrate) navigator.vibrate(30); } catch {}
      setTimeout(() => setAnimState('idle'), 400);
      setErrorsCount(n => n + 1);
      setFeedback('Incorrecto — inténtalo de nuevo');
      setTimeout(() => setFeedback(null), 900);
    }
  };

  const start = () => {
  setPhase('running');
  setPoints(0);
  setErrorsCount(0);
  setFeedback(null);
  setCompleted(false);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (phase !== 'running') return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();

    // Mouse specific handling
    if (e.pointerType === 'mouse') {
      const btn = (e as any).button;
      // Real right button => immediate right attempt
      if (btn === 2) { performAttempt(true, e.clientX, e.clientY, rect); return; }
      // Left button => use long-press mapping
      if (btn === 0) {
        e.preventDefault();
        consumedRef.current = false;
        downDataRef.current = { rect, clientX: e.clientX, clientY: e.clientY };
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = window.setTimeout(() => {
          const data = downDataRef.current; if (!data || consumedRef.current) return;
          consumedRef.current = true;
          performAttempt(true, data.clientX, data.clientY, data.rect); // treat long-hold as right
        }, LONG_PRESS_MS);
      }
      return;
    }

    // Touch/Pen: tap => left; long-press (>= LONG_PRESS_MS) => right
    e.preventDefault();
    consumedRef.current = false;
    downDataRef.current = { rect, clientX: e.clientX, clientY: e.clientY };
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      const data = downDataRef.current; if (!data || consumedRef.current) return;
      consumedRef.current = true;
      performAttempt(true, data.clientX, data.clientY, data.rect); // right click by long-press
    }, LONG_PRESS_MS);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (phase !== 'running') return;
    // For mouse, only handle left-button releases (long-press mapping)
    if (e.pointerType === 'mouse') {
      const btn = (e as any).button;
      if (btn !== 0) return; // right handled on down; others ignored
    }
    const data = downDataRef.current;
    if (!data) return;
    // If long-press already consumed, ignore; otherwise treat as left
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    if (!consumedRef.current) {
      consumedRef.current = true;
      performAttempt(false, data.clientX, data.clientY, data.rect);
    }
    downDataRef.current = null;
  };

  // prevent context menu on right-click inside the area
  const handleContext = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  useEffect(()=>{
    if (points >= targetCount) setPhase('done');
  },[points,targetCount]);

  const claim = async () => {
    setClaiming(true);
    try {
      await completeLesson(lessonId);
      setCompleted(true);
      // buscar siguiente lesson en la misma unidad por order_index > current
      const { data: current } = await supabase.from('lessons').select('unit_id, order_index').eq('id', lessonId).single();
      if (current?.unit_id) {
        const { data: next } = await supabase.from('lessons').select('id').eq('unit_id', current.unit_id).gt('order_index', current.order_index).order('order_index', { ascending: true }).limit(1).single();
        if (next?.id) {
          // navegar a la siguiente lección
          setTimeout(()=> {
            // small delay so user sees success
            (window as any).__navigateToNext?.(next.id) || window.location.assign(`/lessons/${next.id}`);
          }, 700);
        }
      }
    } catch (err: any) {
      setFeedback(err?.message || 'Error al registrar XP. Asegúrate de estar autenticado.');
    } finally { setClaiming(false); }
  };

  if (phase === 'intro') {
    return (
      <div className="p-6 max-w-3xl mx-auto text-center">
        <div className="bg-gradient-to-r from-emerald-400 to-green-500 text-white rounded-2xl p-6 shadow-md">
          <h2 className="text-2xl font-extrabold mb-2">Click Trainer: Red & Blue</h2>
          <p className="mb-4 opacity-90">AZUL = Click Izquierdo | ROJO = Click Derecho. Sin temporizador ni intentos. Completa {targetCount} puntos a tu ritmo; solo se cuentan los errores (incluye tocar fuera del rectángulo). En móvil y escritorio: toque/click rápido = AZUL, mantener presionado ≈ 1s = ROJO.</p>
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
        <p className="mb-2">Has conseguido {points} puntos. ¡Buen trabajo!</p>
        <div className="flex items-center justify-center gap-3 mt-3">
          <Button onClick={claim} disabled={claiming || completed}>{claiming ? 'Registrando...' : (completed ? 'Reclamado' : 'Reclamar XP')}</Button>
          <Button variant="ghost" onClick={()=>setPhase('intro')}>Volver</Button>
        </div>
        {feedback && <div className="mt-3 text-red-600">{feedback}</div>}
        {completed && <div className="mt-3 text-green-600">XP registrada.</div>}
      </div>
    </div>
  );

  // running UI
  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <div>Puntos: {points} / {targetCount}</div>
        <div>Errores: <strong>{errorsCount}</strong></div>
      </div>

      <div className="mb-4 p-4 bg-slate-50 rounded">
        <div className="mb-3 text-sm text-slate-600">Haz click en el rectángulo: usa click izquierdo para AZUL y click derecho para ROJO. Alterna objetivo cada punto.</div>
        <div className="flex items-center justify-center mb-2">
          {/* objetivo badge */}
          <div className={`px-3 py-1 rounded-full text-sm font-semibold ${((points % 2) === 0) ? 'bg-blue-500 text-white' : 'bg-red-500 text-white'} animate-pulse`}>
            Objetivo: {((points % 2) === 0) ? 'AZUL' : 'ROJO'}
          </div>
        </div>
        <div
          ref={areaRef}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onContextMenu={handleContext}
          className={`mx-auto mt-6 rounded-lg bg-white shadow-inner border ${areaWarn ? 'border-red-400 ring-2 ring-red-300 animate-pulse' : 'border-slate-200'}`}
          style={{ width: '80%', height: 360, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', touchAction: 'none' as any }}
        >
          <div className="relative w-full h-full flex items-center justify-center">
              <div
                className={`w-20 h-20 rounded-full shadow-lg transform transition-all duration-500 ${animState === 'success' ? 'scale-110' : ''} ${animState === 'fail' ? 'translate-y-1' : ''}`}
                style={{
                  background: (points % 2) === 0 ? '#0ea5e9' : '#ef4444',
                  boxShadow: animState === 'fail' ? '0 6px 12px rgba(0,0,0,0.12)' : undefined,
                  transform: `translate(${pos.x}px, ${pos.y}px) ${animState === 'success' ? 'scale(1.08)' : ''}`
                }}
              />
              {ripples.map(r => (
                <span key={r.id} className="absolute block rounded-full bg-white/40" style={{ width: 80, height: 80, left: `calc(50% + ${r.left}px - 40px)`, top: `calc(50% + ${r.top}px - 40px)`, transformOrigin: 'center', animation: 'ripple 700ms ease-out' }} />
              ))}
              <style>{`@keyframes ripple { from { opacity: 0.9; transform: scale(0.2); } to { opacity: 0; transform: scale(1.6); } }`}</style>
          </div>
        </div>

        {feedback && <div className="mt-2 text-sm text-amber-700">{feedback}</div>}

      </div>

      <div className="text-xs text-slate-500">Completa los puntos a tu ritmo. Solo se registran los errores.</div>
    </div>
  );
}
