export const HERO_SURFACE = 'relative overflow-hidden rounded-[26px] bg-[linear-gradient(135deg,#00c482_0%,#00bc7c_50%,#00a36c_100%)] text-white shadow-[0_20px_40px_-24px_rgba(0,150,100,0.75)]';

export function HeroWatermark() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute -right-24 -top-[110px] size-[300px] bg-[url('/guilloche.svg')] bg-contain bg-no-repeat opacity-[0.16]"
    />
  );
}
