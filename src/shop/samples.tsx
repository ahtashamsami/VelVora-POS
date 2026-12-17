// Sample pictures for products that have no photo yet.
// Each product gets a drawn garment (by category) in its own colour, hung on a
// hanger, and a dress form for the "Looks" stage. When the owner uploads a real
// photo in the POS, that photo is shown instead.
import { useId } from 'react';

// ---------------------------------------------------------------------------
// Colour names from the POS → swatch colours
// ---------------------------------------------------------------------------
const COLOR_MAP: Array<[RegExp, string]> = [
  [/burgundy|maroon|mehroon|meroon|wine/i, '#6B1E33'],
  [/plum/i, '#7B4A63'],
  [/black/i, '#1E1A1B'],
  [/off ?white|cream/i, '#EFE3CF'],
  [/white|ivory/i, '#F7F3EF'],
  [/skin|nude|beige|tan/i, '#D9B39A'],
  [/peach/i, '#F2B9A0'],
  [/baby pink|light pink/i, '#F3C6CF'],
  [/t-? ?pink/i, '#E39AAE'],
  [/pink|rose/i, '#E48AA4'],
  [/red/i, '#B3243A'],
  [/navy/i, '#1F2A4A'],
  [/sky|light blue/i, '#9CC3E6'],
  [/blue/i, '#3559A8'],
  [/sage/i, '#9AAE8F'],
  [/sea green|teal/i, '#4E9A8A'],
  [/green|mint/i, '#5E8C6A'],
  [/light purple|lavender|lilac/i, '#B9A0D2'],
  [/purple/i, '#7A5BA0'],
  [/grey|gray|silver/i, '#9A9497'],
  [/brown|coffee|choco|mocha/i, '#6A4636'],
  [/yellow|mustard/i, '#E1B84A'],
  [/orange/i, '#E07B3C'],
];

function lookup(color: string): string | null {
  for (const [re, hex] of COLOR_MAP) if (re.test(color)) return hex;
  return null;
}

export function swatch(color: string): string {
  return lookup(color) ?? '#C98A97';
}

export function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return r * 0.299 + g * 0.587 + b * 0.114 > 170;
}

function mix(hex: string, other: string, t: number): string {
  const a = parseInt(hex.slice(1), 16);
  const b = parseInt(other.slice(1), 16);
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}

/** Main colour and trim colour. "Red-Black" → red with black lace; "Black+ Grey" → black with grey. */
export function garmentColors(color: string): { main: string; trim: string } {
  const parts = color.split(/\s*[-+/&]\s*|\s+and\s+/i).filter(Boolean);
  if (parts.length >= 2) {
    const a = lookup(parts[0]);
    const b = lookup(parts.slice(1).join(' '));
    if (a && b && a !== b) return { main: a, trim: b };
  }
  const main = swatch(color);
  return { main, trim: isLight(main) ? mix(main, '#5E1A2E', 0.28) : mix(main, '#FFFFFF', 0.32) };
}

// ---------------------------------------------------------------------------
// Garment kind from category + name
// ---------------------------------------------------------------------------
export type GarmentKind = 'slip' | 'pajama' | 'robe' | 'bodysuit' | 'belt' | 'bra' | 'brief' | 'set';

export function garmentKind(category: string, name: string): GarmentKind {
  const c = category.toLowerCase();
  const n = name.toLowerCase();
  if (/belt|cincher/.test(n)) return 'belt';
  if (/robe|hood|hoddie|kimono/.test(n)) return 'robe';
  if (/shape/.test(c)) return 'bodysuit';
  if (/sleep|pajama|pyjama|night suit/.test(c)) return 'pajama';
  if (/^bra/.test(c)) return 'bra';
  if (/under|pant|brief|knicker/.test(c)) return 'brief';
  if (/linger/.test(c)) return 'set';
  return 'slip';
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------
function Defs({ id, main }: { id: string; main: string }) {
  const light = isLight(main);
  return (
    <defs>
      {/* Silk sheen across the fabric */}
      <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="1" y2="0.25">
        <stop offset="0" stopColor="#000" stopOpacity={light ? 0.1 : 0.22} />
        <stop offset="0.32" stopColor="#fff" stopOpacity={light ? 0.35 : 0.2} />
        <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        <stop offset="0.78" stopColor="#000" stopOpacity={light ? 0.06 : 0.12} />
        <stop offset="1" stopColor="#000" stopOpacity={light ? 0.14 : 0.3} />
      </linearGradient>
      <linearGradient id={`${id}-fall`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.08" />
        <stop offset="1" stopColor="#000" stopOpacity={light ? 0.08 : 0.18} />
      </linearGradient>
      <radialGradient id={`${id}-bg`} cx="0.5" cy="0.42" r="0.7">
        <stop offset="0" stopColor={mix(main, '#FFFBF8', 0.9)} />
        <stop offset="1" stopColor={mix(main, '#F4EAE6', 0.8)} />
      </radialGradient>
      <pattern id={`${id}-lace`} width="8" height="8" patternUnits="userSpaceOnUse">
        <circle cx="4" cy="4" r="2.2" fill="none" stroke="currentColor" strokeWidth="0.9" />
        <circle cx="0" cy="0" r="1" fill="currentColor" />
        <circle cx="8" cy="8" r="1" fill="currentColor" />
      </pattern>
    </defs>
  );
}

/** Fabric = colour + sheen + vertical fall, all clipped to one path. */
function Fabric({ id, d, main }: { id: string; d: string; main: string }) {
  return (
    <g>
      <path d={d} fill={main} />
      <path d={d} fill={`url(#${id}-sheen)`} />
      <path d={d} fill={`url(#${id}-fall)`} />
    </g>
  );
}

function Scallops({ x1, x2, y, r, color, opacity = 1 }: { x1: number; x2: number; y: number; r: number; color: string; opacity?: number }) {
  const n = Math.max(3, Math.round((x2 - x1) / (r * 2)));
  const step = (x2 - x1) / n;
  let d = `M${x1} ${y}`;
  for (let i = 0; i < n; i++) d += ` q${step / 2} ${r * 1.6} ${step} 0`;
  return <path d={d} fill="none" stroke={color} strokeWidth={r * 0.9} strokeLinecap="round" opacity={opacity} />;
}

function Hanger({ clip }: { clip?: boolean }) {
  return (
    <g>
      <path d="M100 40 V30 C100 20 112 18 113 26 C114 32 108 34 106 31" fill="none" stroke="#9C8C80" strokeWidth="2.6" strokeLinecap="round" />
      {clip ? (
        <>
          <rect x="44" y="40" width="112" height="8" rx="4" fill="#C9A57A" />
          <rect x="50" y="46" width="10" height="14" rx="2" fill="#B08A5E" />
          <rect x="140" y="46" width="10" height="14" rx="2" fill="#B08A5E" />
        </>
      ) : (
        <path d="M36 62 Q100 34 164 62" fill="none" stroke="#C9A57A" strokeWidth="7" strokeLinecap="round" />
      )}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Garments on a hanger (viewBox 200 × 250)
// ---------------------------------------------------------------------------
function SlipOnHanger({ id, main, trim }: { id: string; main: string; trim: string }) {
  const body =
    'M68 92 C66 120 70 138 64 160 C56 192 48 218 42 238 Q100 252 158 238 C152 218 144 192 136 160 C130 138 134 120 132 92 Q116 108 100 104 Q84 108 68 92 Z';
  return (
    <g>
      <path d="M80 52 L70 94 M120 52 L130 94" stroke={trim} strokeWidth="2.2" fill="none" />
      <Fabric id={id} d={body} main={main} />
      {/* Lace cups */}
      <g style={{ color: trim }} opacity="0.9">
        <path d="M68 92 Q78 84 98 104 Q84 112 70 108 Z" fill={`url(#${id}-lace)`} />
        <path d="M132 92 Q122 84 102 104 Q116 112 130 108 Z" fill={`url(#${id}-lace)`} />
      </g>
      <path d="M68 92 Q84 108 100 104 Q116 108 132 92" fill="none" stroke={trim} strokeWidth="2" />
      <path d="M100 104 L100 112" stroke={trim} strokeWidth="1.4" />
      {/* Soft folds */}
      <path d="M86 130 C84 170 76 205 70 240 M114 130 C116 170 124 205 130 240" stroke="#000" strokeOpacity="0.08" strokeWidth="3" fill="none" />
      {/* Lace hem */}
      <g style={{ color: trim }} opacity="0.85">
        <path d="M46 226 Q100 240 154 226 L158 238 Q100 252 42 238 Z" fill={`url(#${id}-lace)`} />
      </g>
      <Scallops x1={42} x2={158} y={240} r={4} color={trim} />
    </g>
  );
}

function PajamaOnHanger({ id, main, trim }: { id: string; main: string; trim: string }) {
  const pants = 'M66 150 L134 150 L142 246 L108 246 L100 186 L92 246 L58 246 Z';
  const shirt = 'M50 64 L84 56 Q100 70 116 56 L150 64 L172 128 L152 136 L140 100 L142 182 L58 182 L60 100 L48 136 L28 128 Z';
  return (
    <g>
      <Fabric id={id} d={pants} main={main} />
      <path d="M100 186 L100 160" stroke="#000" strokeOpacity="0.12" strokeWidth="1.5" />
      <path d="M58 240 L92 240 M108 240 L142 240" stroke={trim} strokeWidth="5" />
      <Fabric id={id} d={shirt} main={main} />
      {/* Collar and piping */}
      <path d="M84 56 L94 96 L100 90 L106 96 L116 56" fill={trim} opacity="0.95" />
      <path d="M100 90 L100 182" stroke={trim} strokeWidth="1.6" />
      <path d="M30 124 L48 132 M170 124 L152 132" stroke={trim} strokeWidth="5" strokeLinecap="round" />
      <path d="M70 120 h20 v16 h-20 z" fill="none" stroke={trim} strokeWidth="1.6" />
      {[110, 132, 154].map((y) => (
        <circle key={y} cx="104" cy={y} r="2.2" fill={trim} />
      ))}
    </g>
  );
}

function RobeOnHanger({ id, main, trim }: { id: string; main: string; trim: string }) {
  const robe = 'M52 64 L86 56 L100 120 L114 56 L148 64 L174 140 L152 148 L142 110 L148 244 L52 244 L58 110 L48 148 L26 140 Z';
  return (
    <g>
      <Fabric id={id} d={robe} main={main} />
      <path d="M86 56 L100 120 L114 56" fill="none" stroke={trim} strokeWidth="7" strokeLinejoin="round" />
      <path d="M100 120 L92 244" stroke={trim} strokeWidth="5" />
      <path d="M56 150 Q100 160 144 150" stroke={trim} strokeWidth="6" fill="none" />
      <path d="M100 156 l-10 40 M100 156 l8 44" stroke={trim} strokeWidth="5" strokeLinecap="round" />
      <path d="M28 136 L50 144 M172 136 L150 144" stroke={trim} strokeWidth="6" strokeLinecap="round" />
    </g>
  );
}

function BodysuitOnHanger({ id, main, trim }: { id: string; main: string; trim: string }) {
  const body =
    'M70 92 Q100 104 130 92 C136 118 128 138 132 158 C136 178 144 196 146 214 L114 222 Q100 212 86 222 L54 214 C56 196 64 178 68 158 C72 138 64 118 70 92 Z';
  return (
    <g>
      <path d="M80 52 L72 94 M120 52 L128 94" stroke={main} strokeWidth="6" strokeLinecap="round" />
      <Fabric id={id} d={body} main={main} />
      <path d="M70 92 Q100 104 130 92" fill="none" stroke={trim} strokeWidth="2.4" />
      {/* Shaping panels */}
      <path d="M82 120 C92 150 92 176 84 210 M118 120 C108 150 108 176 116 210" fill="none" stroke={trim} strokeWidth="1.6" strokeDasharray="3 3" />
      <path d="M74 166 Q100 178 126 166" fill="none" stroke="#000" strokeOpacity="0.12" strokeWidth="6" />
      <path d="M54 214 L86 222 Q100 212 114 222 L146 214" fill="none" stroke={trim} strokeWidth="2.4" />
    </g>
  );
}

function BeltOnHanger({ id, main, trim }: { id: string; main: string; trim: string }) {
  const belt = 'M52 84 Q100 100 148 84 L140 120 Q144 150 150 180 Q100 196 50 180 Q56 150 60 120 Z';
  return (
    <g>
      <Fabric id={id} d={belt} main={main} />
      {/* Bones */}
      {[70, 86, 114, 130].map((x) => (
        <path key={x} d={`M${x} ${x < 100 ? 92 + (x - 70) / 4 : 98 - (x - 114) / 4} L${x} ${184 + (x < 100 ? 2 : -2)}`} stroke={trim} strokeWidth="1.6" opacity="0.8" />
      ))}
      {/* Hook-and-eye front */}
      <path d="M100 96 L100 190" stroke={trim} strokeWidth="6" />
      {Array.from({ length: 8 }).map((_, i) => (
        <circle key={i} cx="100" cy={104 + i * 11} r="1.6" fill={isLight(trim) ? '#5E1A2E' : '#fff'} />
      ))}
      <path d="M52 84 Q100 100 148 84 M50 180 Q100 196 150 180" fill="none" stroke={trim} strokeWidth="3" />
      <path d="M55 60 L58 86 M145 60 L142 86" stroke="#B08A5E" strokeWidth="2" />
    </g>
  );
}

function BraShape({ id, main, trim, y = 0 }: { id: string; main: string; trim: string; y?: number }) {
  const cups = `M56 ${96 + y} Q60 ${70 + y} 84 ${68 + y} Q98 ${76 + y} 100 ${104 + y} Q102 ${76 + y} 116 ${68 + y} Q140 ${70 + y} 144 ${96 + y} L146 ${118 + y} Q100 ${128 + y} 54 ${118 + y} Z`;
  return (
    <g>
      <path d={`M84 ${68 + y} L80 52 M116 ${68 + y} L120 52`} stroke={trim} strokeWidth="2.2" />
      <Fabric id={id} d={cups} main={main} />
      <g style={{ color: trim }} opacity="0.85">
        <path d={`M62 ${92 + y} Q66 ${76 + y} 84 ${74 + y} Q94 ${80 + y} 96 ${98 + y} Q78 ${90 + y} 62 ${92 + y} Z`} fill={`url(#${id}-lace)`} />
        <path d={`M138 ${92 + y} Q134 ${76 + y} 116 ${74 + y} Q106 ${80 + y} 104 ${98 + y} Q122 ${90 + y} 138 ${92 + y} Z`} fill={`url(#${id}-lace)`} />
      </g>
      <path d={`M54 ${118 + y} Q100 ${128 + y} 146 ${118 + y}`} fill="none" stroke={trim} strokeWidth="3" />
      <circle cx="100" cy={104 + y} r="2.4" fill={trim} />
    </g>
  );
}

function BriefShape({ id, main, trim, y = 0 }: { id: string; main: string; trim: string; y?: number }) {
  const d = `M58 ${150 + y} Q100 ${160 + y} 142 ${150 + y} L136 ${176 + y} Q114 ${186 + y} 106 ${214 + y} L94 ${214 + y} Q86 ${186 + y} 64 ${176 + y} Z`;
  return (
    <g>
      <Fabric id={id} d={d} main={main} />
      <path d={`M58 ${150 + y} Q100 ${160 + y} 142 ${150 + y}`} fill="none" stroke={trim} strokeWidth="3" />
      <Scallops x1={64} x2={94} y={177 + y} r={2.4} color={trim} opacity={0.8} />
      <Scallops x1={106} x2={136} y={177 + y} r={2.4} color={trim} opacity={0.8} />
      <circle cx="100" cy={160 + y} r="2.2" fill={trim} />
    </g>
  );
}

// ---------------------------------------------------------------------------
// Public: product sample picture
// ---------------------------------------------------------------------------
export function SampleGarment({ category, name, color, className, label }: {
  category: string;
  name: string;
  color: string;
  className?: string;
  label?: string;
}) {
  const id = useId().replace(/:/g, '');
  const { main, trim } = garmentColors(color);
  const kind = garmentKind(category, name);
  return (
    <svg viewBox="0 0 200 260" className={className} role="img" aria-label={label ?? `${name}, ${color}`} preserveAspectRatio="xMidYMid meet">
      <Defs id={id} main={main} />
      <rect x="-60" y="-40" width="320" height="340" fill={`url(#${id}-bg)`} />
      <ellipse cx="100" cy="252" rx="64" ry="5" fill="#000" opacity="0.06" />
      <Hanger clip={kind === 'belt' || kind === 'brief'} />
      {kind === 'slip' && <SlipOnHanger id={id} main={main} trim={trim} />}
      {kind === 'pajama' && <PajamaOnHanger id={id} main={main} trim={trim} />}
      {kind === 'robe' && <RobeOnHanger id={id} main={main} trim={trim} />}
      {kind === 'bodysuit' && <BodysuitOnHanger id={id} main={main} trim={trim} />}
      {kind === 'belt' && <BeltOnHanger id={id} main={main} trim={trim} />}
      {kind === 'bra' && <BraShape id={id} main={main} trim={trim} y={6} />}
      {kind === 'brief' && <BriefShape id={id} main={main} trim={trim} y={-86} />}
      {kind === 'set' && (
        <>
          <BraShape id={id} main={main} trim={trim} />
          <BriefShape id={id} main={main} trim={trim} y={12} />
        </>
      )}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Public: dress form wearing a piece (the "model" on the Looks stage)
// viewBox 220 × 400
// ---------------------------------------------------------------------------
export function DressForm({ category, name, color, className, label }: {
  category: string;
  name: string;
  color: string;
  className?: string;
  label?: string;
}) {
  const id = useId().replace(/:/g, '');
  const { main, trim } = garmentColors(color);
  const kind = garmentKind(category, name);
  const linen = '#EFE4DA';
  const torso =
    'M68 62 C58 68 54 82 56 98 C58 122 68 142 70 162 C68 182 60 202 62 218 Q110 234 158 218 C160 202 152 182 150 162 C152 142 162 122 164 98 C166 82 162 68 152 62 Q110 50 68 62 Z';
  return (
    <svg viewBox="0 0 220 400" className={className} role="img" aria-label={label ?? `${name}, ${color}, on a dress form`}>
      <Defs id={id} main={main} />
      <ellipse cx="110" cy="392" rx="70" ry="6" fill="#000" opacity="0.07" />
      {/* Stand */}
      <path d="M110 220 V372 M110 372 L64 392 M110 372 L156 392 M110 372 L110 394" stroke="#8C7A6C" strokeWidth="4" strokeLinecap="round" />
      {/* Form */}
      <rect x="100" y="22" width="20" height="18" rx="5" fill="#B08A5E" />
      <path d="M96 40 Q110 34 124 40 L128 58 Q110 54 92 58 Z" fill={linen} stroke="#D8C8BA" />
      <path d={torso} fill={linen} stroke="#D8C8BA" strokeWidth="1.5" />
      <path d={torso} fill={`url(#${id}-sheen)`} opacity="0.5" />
      <path d="M110 58 V226" stroke="#D8C8BA" strokeWidth="1" />

      {kind === 'slip' && (
        <g>
          <path d="M84 60 L78 104 M136 60 L142 104" stroke={trim} strokeWidth="2.4" />
          <Fabric id={id} d="M76 100 Q94 120 110 114 Q126 120 144 100 C150 132 146 150 150 170 C158 230 170 284 178 330 Q110 348 42 330 C50 284 62 230 70 170 C74 150 70 132 76 100 Z" main={main} />
          <g style={{ color: trim }} opacity="0.9">
            <path d="M76 100 Q88 92 108 114 Q92 124 78 118 Z" fill={`url(#${id}-lace)`} />
            <path d="M144 100 Q132 92 112 114 Q128 124 142 118 Z" fill={`url(#${id}-lace)`} />
            <path d="M46 314 Q110 330 174 314 L178 330 Q110 348 42 330 Z" fill={`url(#${id}-lace)`} />
          </g>
          <path d="M76 100 Q94 120 110 114 Q126 120 144 100" fill="none" stroke={trim} strokeWidth="2" />
          <path d="M92 150 C88 210 78 270 70 332 M128 150 C132 210 142 270 150 332" stroke="#000" strokeOpacity="0.08" strokeWidth="4" fill="none" />
          <Scallops x1={42} x2={178} y={331} r={4.5} color={trim} />
        </g>
      )}
      {(kind === 'pajama' || kind === 'robe') && (
        <g>
          <Fabric id={id} d="M60 64 L92 56 L110 110 L128 56 L160 64 L186 170 L166 178 L156 130 L160 262 L60 262 L64 130 L54 178 L34 170 Z" main={main} />
          <path d="M92 56 L110 110 L128 56" fill="none" stroke={trim} strokeWidth="7" strokeLinejoin="round" />
          {kind === 'robe' ? (
            <>
              <path d="M110 110 L100 262" stroke={trim} strokeWidth="5" />
              <path d="M62 170 Q110 182 158 170" stroke={trim} strokeWidth="7" fill="none" />
              <path d="M110 178 l-12 48 M110 178 l10 52" stroke={trim} strokeWidth="6" strokeLinecap="round" />
            </>
          ) : (
            <>
              <path d="M110 110 V262" stroke={trim} strokeWidth="1.8" />
              {[132, 160, 188, 216].map((y) => (
                <circle key={y} cx="115" cy={y} r="2.6" fill={trim} />
              ))}
              <path d="M74 140 h24 v20 h-24 z" fill="none" stroke={trim} strokeWidth="1.8" />
            </>
          )}
          <path d="M36 166 L56 174 M184 166 L164 174" stroke={trim} strokeWidth="6" strokeLinecap="round" />
          <path d="M60 256 L160 256" stroke={trim} strokeWidth="4" />
        </g>
      )}
      {(kind === 'bodysuit' || kind === 'belt') && (
        <g>
          {kind === 'bodysuit' && <path d="M86 60 L80 104 M134 60 L140 104" stroke={main} strokeWidth="7" strokeLinecap="round" />}
          <Fabric
            id={id}
            d={
              kind === 'bodysuit'
                ? 'M74 100 Q110 114 146 100 C154 126 150 144 150 162 C152 182 158 202 158 218 L126 228 Q110 216 94 228 L62 218 C62 202 68 182 70 162 C70 144 66 126 74 100 Z'
                : 'M62 128 Q110 142 158 128 C152 144 150 154 150 166 C152 180 156 192 158 204 Q110 218 62 204 C64 192 68 180 70 166 C70 154 68 144 62 128 Z'
            }
            main={main}
          />
          {kind === 'belt' ? (
            <>
              <path d="M110 136 V212" stroke={trim} strokeWidth="6" />
              {Array.from({ length: 7 }).map((_, i) => (
                <circle key={i} cx="110" cy={144 + i * 10} r="1.6" fill={isLight(trim) ? '#5E1A2E' : '#fff'} />
              ))}
            </>
          ) : (
            <path d="M88 126 C98 160 98 190 90 220 M132 126 C122 160 122 190 130 220" fill="none" stroke={trim} strokeWidth="1.8" strokeDasharray="3 3" />
          )}
        </g>
      )}
      {(kind === 'bra' || kind === 'set' || kind === 'brief') && (
        <g transform="translate(10 18)">
          {kind !== 'brief' && <BraShape id={id} main={main} trim={trim} />}
          {kind !== 'bra' && <BriefShape id={id} main={main} trim={trim} y={34} />}
        </g>
      )}
    </svg>
  );
}
