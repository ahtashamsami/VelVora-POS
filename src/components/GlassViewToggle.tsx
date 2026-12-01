import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { isGlassView, setGlassView, subscribeGlassView } from '../lib/glassTheme.ts';

export function GlassViewToggle({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const [on, setOn] = useState(isGlassView);
  useEffect(() => subscribeGlassView(setOn), []);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => setGlassView(!on)}
      title={on ? 'Switch to normal view' : 'Switch to glass view'}
      className={`w-full ${size === 'lg' ? 'h-11' : 'h-10'} px-3 rounded-lg border border-[#E9DFD9] bg-white hover:bg-[#F8EFF1] text-xs font-semibold text-[#2B1D1B] inline-flex items-center justify-between gap-2 transition-colors cursor-pointer`}
    >
      <span className="inline-flex items-center gap-2">
        <Sparkles className="w-3.5 h-3.5 text-[#6B1E33]" />
        <span>Glass view</span>
      </span>
      <span
        aria-hidden="true"
        className={`relative w-9 h-5 rounded-full transition-colors ${on ? 'bg-[#6B1E33]' : 'bg-[#D9CCC6]'}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : ''}`}
        />
      </span>
    </button>
  );
}
