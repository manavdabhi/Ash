// A chat bubble with two eyes: stands for Discord without using its logo.

export function DiscordMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M7.5 5.2c3-1 6-1 9 0 2.6 3.2 3.9 6.7 4 10.8-1.6 1.3-3.2 2.2-5 2.7l-1.2-2.1c-1.5.4-3.1.4-4.6 0l-1.2 2.1c-1.8-.5-3.4-1.4-5-2.7.1-4.1 1.4-7.6 4-10.8Z" />
      <circle cx="9" cy="12.2" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12.2" r="1.35" fill="currentColor" stroke="none" />
    </svg>
  );
}
