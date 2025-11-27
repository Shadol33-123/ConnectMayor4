import React from 'react';

const STORAGE_KEY = 'ui:rootFontSizePx';
const MIN_SIZE = 14;
const MAX_SIZE = 22;
const STEP = 1;

function clamp(n: number, min: number, max: number) {
	return Math.min(max, Math.max(min, n));
}

function getInitialSize(): number {
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		if (saved) {
			const n = parseInt(saved, 10);
			if (!Number.isNaN(n)) return clamp(n, MIN_SIZE, MAX_SIZE);
		}
	} catch {}
	if (typeof window !== 'undefined') {
		const cs = getComputedStyle(document.documentElement);
		const base = parseFloat(cs.fontSize || '16');
		return clamp(Math.round(base), MIN_SIZE, MAX_SIZE);
	}
	return 16;
}

function applySize(px: number) {
	if (typeof document !== 'undefined') {
		document.documentElement.style.fontSize = `${px}px`;
	}
}

export default function FontSizeControls() {
	const [size, setSize] = React.useState<number>(() => getInitialSize());

	React.useEffect(() => {
		applySize(size);
		try { localStorage.setItem(STORAGE_KEY, String(size)); } catch {}
	}, [size]);

	const inc = () => setSize(s => clamp(s + STEP, MIN_SIZE, MAX_SIZE));
	const dec = () => setSize(s => clamp(s - STEP, MIN_SIZE, MAX_SIZE));

	return (
		<div className="fixed bottom-3 left-3 z-50 print:hidden" aria-label="Controles de tamaño de letra">
			<div className="relative">
				<div className="flex flex-col items-start pointer-events-auto">
					<button
						type="button"
						onClick={inc}
						aria-label="Aumentar tamaño de letra"
						className="h-9 w-9 rounded-full bg-white text-slate-800 shadow-md border border-slate-200 hover:bg-slate-50 active:scale-95 transition transform flex items-center justify-center"
						title="Aumentar texto (A+)"
					>
						<span className="text-sm font-semibold leading-none">A+</span>
					</button>
					<button
						type="button"
						onClick={dec}
						aria-label="Disminuir tamaño de letra"
						className="h-9 w-9 -mt-1 rounded-full bg-white text-slate-800 shadow-md border border-slate-200 hover:bg-slate-50 active:scale-95 transition transform flex items-center justify-center"
						title="Disminuir texto (A-)"
					>
						<span className="text-sm font-semibold leading-none">A−</span>
					</button>
				</div>
				<div className="absolute -right-2 top-0 translate-x-full px-1.5 py-0.5 rounded text-[10px] leading-none bg-white/80 text-slate-600 border border-slate-200 shadow-sm select-none" aria-hidden>
					{size}px
				</div>
			</div>
		</div>
	);
}
