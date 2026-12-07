import Image from "next/image";
import Link from "next/link";

/** RentTrust logo: house symbol next to the wordmark. */
export function BrandMark({ href = "/", priority = true }: { href?: string; priority?: boolean }) {
  return (
    <Link href={href} aria-label="RentTrust" className="group inline-flex shrink-0 items-center gap-2 rounded-md">
      <Image src="/brand/logo-symbol.png" alt="" width={843} height={517} sizes="48px" priority={priority} className="h-7 w-auto" />
      <Image src="/brand/logo-wordmark.png" alt="RentTrust" width={1306} height={241} sizes="100px" priority={priority} className="h-[18px] w-auto" />
    </Link>
  );
}
