/** A collectible card with a gem: the sign of NFT rentals. Drawn, because phones show the picture emoji as a grey frame. */
export function NftArt({ size = 26 }: { size?: number }) {
  return <svg className="nft-art" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true"><defs>
    <linearGradient id="nft-card" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#5fe3d0"/><stop offset=".5" stopColor="#4a9bff"/><stop offset="1" stopColor="#8a5cff"/></linearGradient>
    <linearGradient id="nft-gem" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#bfe9ff"/></linearGradient></defs>
    <rect x="12" y="6" width="29" height="35" rx="8" transform="rotate(12 26.500 23.500)" fill="#fff" opacity=".38"/>
    <rect x="7" y="6.500" width="31" height="36" rx="8.500" fill="url(#nft-card)" stroke="#e6fbff" strokeWidth="1.800"/>
    <path d="M16.500 17h12l5 6.500-11 12.500-11-12.500z" fill="url(#nft-gem)" strokeLinejoin="round"/>
    <path d="M11.500 23.500h22M16.500 17l2.700 6.500 3.300 12.500 3.300-12.500 2.700-6.500M19.200 23.500l3.300-6.500 3.300 6.500" fill="none" stroke="#3f7fe0" strokeWidth="1.300" strokeLinejoin="round" strokeLinecap="round" opacity=".75"/>
    <path d="M41 3l1.400 3.600L46 8l-3.600 1.400L41 13l-1.400-3.600L36 8l3.600-1.400z" fill="#ffe27a"/></svg>;
}
