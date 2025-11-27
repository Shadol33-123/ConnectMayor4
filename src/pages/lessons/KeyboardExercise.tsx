import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '@/components/ui/Button';
import { completeLesson } from '@/lib/progress';

type Props = { lessonId: string };

const WORDS = [
  'casa','gato','arbol','sol','mesa','libro','puerta','botella','silla','bicicleta','ventana','cielo'
];

export default function KeyboardExercise({ lessonId }: Props) {
  const [phase, setPhase] = useState<'intro'|'running'|'done'>('intro');
  const navigate = useNavigate();
  const words = useMemo(() => {
    // pick 8 random distinct words
    const shuffled = [...WORDS].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, 8);
  }, []);
  const [index, setIndex] = useState(0);
  const [input, setInput] = useState('');
  const [correctCount, setCorrectCount] = useState(0);
  // Contador de errores, sin bloqueo
  const [errorsCount, setErrorsCount] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  const capitalizeFirst = (s: string) => s.length ? s[0].toUpperCase() + s.slice(1) : s;

  // Sin límite de tiempo en esta versión

  useEffect(() => {
    if (correctCount >= words.length) {
      setPhase('done');
    }
  }, [correctCount, words.length]);

  const start = () => {
    setPhase('running');
    setIndex(0);
    setInput('');
    setCorrectCount(0);
    setErrorsCount(0);
    setCompleted(false);
  };

  const handleSubmit = (e?: any) => {
    if (e) e.preventDefault();
    const target = words[index];
    const targetCap = capitalizeFirst(target);
    const typed = input.trim();
    if (typed === targetCap) {
      setCorrectCount(c => c + 1);
      setIndex(i => Math.min(i + 1, words.length - 1));
      setInput('');
      setFeedback('Correcto');
      setTimeout(()=>setFeedback(null),900);
      return;
    }
    // incorrecto: sin bloqueo; mantener contador de errores
    const lowerEq = typed.toLowerCase() === target.toLowerCase();
    setErrorsCount(n => n + 1);
    if (lowerEq && (typed[0] === typed[0]?.toLowerCase())) {
      setFeedback('Casi: la primera letra debe ser mayúscula');
    } else {
      setFeedback('Incorrecto — inténtalo de nuevo');
    }
    setTimeout(()=>setFeedback(null),900);
  };

  const claim = async () => {
    setClaimError(null);
    setClaiming(true);
    try {
      await completeLesson(lessonId);
      setCompleted(true);
    } catch (err: any) {
      console.error(err);
      setClaimError(err?.message || 'Error al registrar XP. Asegúrate de estar autenticado.');
    } finally {
      setClaiming(false);
    }
  };

  if (phase === 'intro') {
    return (
      <div className="p-6 max-w-2xl mx-auto text-center">
        <div className="bg-gradient-to-r from-emerald-400 to-green-500 text-white rounded-2xl p-6 shadow-md">
          <h2 className="text-2xl font-extrabold mb-2">¡Bienvenido al ejercicio de teclado!</h2>
          <p className="mb-4 opacity-90">En este ejercicio practicarás escribir palabras sencillas. La <strong>primera letra</strong> debe ir en <strong>mayúscula</strong>. No hay límite de tiempo: son <strong>8 palabras</strong> y solo se registran errores.</p>
          <div className="flex items-center justify-center gap-3">
            <Button onClick={start}>Comenzar</Button>
            <Button className="bg-blue-600 text-white hover:bg-blue-700 focus:ring-blue-400" onClick={() => navigate('/lessons')}>Volver a lecciones</Button>
          </div>
        </div>
        <div className="mt-4 text-sm text-slate-600">Consejo: escribe con calma y sin usar copiar/pegar.</div>
      </div>
    );
  }

  if (phase === 'done') return (
    <div className="p-6 max-w-2xl mx-auto text-center">
      <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-6">
        <h2 className="text-2xl font-bold mb-2 text-emerald-800">¡Completado!</h2>
        <p className="mb-2">Has escrito las {words.length} palabras correctamente. ¡Buen trabajo!</p>
        <div className="flex items-center justify-center gap-3 mt-3">
          <Button onClick={claim} className="mb-2" disabled={claiming || completed}>
            {claiming ? 'Registrando...' : (completed ? 'Reclamado' : 'Reclamar XP')}
          </Button>
          <Button variant="ghost" onClick={() => setPhase('intro')}>Volver</Button>
        </div>
        {claimError && <div className="mt-3 text-red-600">{claimError}</div>}
        {completed && <div className="mt-3 text-green-600">XP registrada.</div>}
      </div>
    </div>
  );

  // running
  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <div>Progreso: {correctCount}/{words.length}</div>
        <div>Errores: <strong>{errorsCount}</strong></div>
      </div>
      <div className="mb-4 p-4 bg-slate-50 rounded">
        <div className="text-sm text-slate-600 mb-2">Escribe la palabra:</div>
        <div className="text-2xl font-mono mb-2">{capitalizeFirst(words[index])}</div>
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input autoFocus autoCapitalize="words" value={input} onChange={e=>setInput(e.target.value)} className="flex-1 border px-3 py-2 rounded" />
          <Button type="submit">Enviar</Button>
        </form>
        <div className="mt-2 text-sm text-slate-600">Errores: <strong>{errorsCount}</strong></div>
        {feedback && <div className="mt-2 text-sm text-amber-700">{feedback}</div>}
      </div>
      <div className="text-xs text-slate-500">Completa todas las palabras para reclamar la XP.</div>
    </div>
  );
}
