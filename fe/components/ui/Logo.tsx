import Link from 'next/link';

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 hover:opacity-80 transition">
      <img width={32} height={32} src="/favicon.svg" alt="ChatSmile logo" className="h-8 w-8 max-[480px]:h-7 max-[480px]:w-7" />
      <span className="text-lg font-semibold text-primary max-[480px]:hidden">ChatSmile</span>
    </Link>
  );
}
