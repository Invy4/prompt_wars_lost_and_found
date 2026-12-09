function svgDataUrl(svgBody) {
  const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160" width="240" height="160">${svgBody}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(full, 'utf8').toString('base64')}`;
}

/**
 * Generates lightweight (<2 KB each) vector demo records so the Cloud Run app
 * is immediately testable without committing binary datasets to Git.
 */
export function buildDemoSeed() {
  const now = Date.now();
  const hoursAgo = (h) => new Date(now - h * 3600 * 1000).toISOString();

  const items = [
    {
      id: 'item_demo_lost_earbuds',
      type: 'lost',
      title: 'Sony LinkBuds S Earbuds Case (Navy Blue)',
      description: 'Matte navy wireless earbuds charging case with a small silver star sticker on the lid and minor corner scuff.',
      locationName: 'NIAT Library 2nd Floor Quiet Zone',
      lat: 17.4435,
      lng: 78.3772,
      eventTime: hoursAgo(5),
      reporterName: 'Aarav K.',
      contactHint: 'Campus Desk / Claim Code',
      secretHint: 'Silver star sticker on lid, right earbud mesh slightly dented',
      status: 'REPORTED',
      image: {
        mimeType: 'image/svg+xml',
        dataUrl: svgDataUrl(
          '<rect width="240" height="160" rx="16" fill="#0f172a"/><rect x="65" y="42" width="110" height="76" rx="22" fill="#1e3a8a" stroke="#60a5fa" stroke-width="3"/><line x1="65" y1="74" x2="175" y2="74" stroke="#93c5fd" stroke-width="2"/><polygon points="150,50 153,56 160,57 155,61 156,68 150,64 144,68 145,61 140,57 147,56" fill="#e2e8f0"/>'
        )
      },
      vision: {
        mode: 'seed',
        category: 'electronics',
        brand: 'Sony',
        colors: ['navy', 'blue', 'silver'],
        publicTags: ['earbuds', 'charging case', 'navy', 'wireless', 'sony'],
        altText: 'Navy blue wireless earbuds charging case illustration with a star sticker on top',
        piiDetected: false,
        hiddenTraits: ['Silver star sticker on the top lid', 'Minor scuff on bottom-left corner']
      },
      embedding: null,
      createdAt: hoursAgo(5)
    },
    {
      id: 'item_demo_found_earbuds',
      type: 'found',
      title: 'Found Navy Wireless Earbuds Case',
      description: 'Found a dark blue wireless earbuds charging case near the library study carrels. Unique markings hidden for owner verification.',
      locationName: 'NIAT Library Study Carrels',
      lat: 17.4437,
      lng: 78.3774,
      eventTime: hoursAgo(3),
      reporterName: 'Priya S. (Finder)',
      contactHint: 'Library Security Counter',
      secretHint: 'Has a small silver star sticker on the lid and a scuff on bottom-left corner',
      status: 'REPORTED',
      image: {
        mimeType: 'image/svg+xml',
        dataUrl: svgDataUrl(
          '<rect width="240" height="160" rx="16" fill="#111827"/><rect x="68" y="44" width="104" height="72" rx="20" fill="#172554" stroke="#38bdf8" stroke-width="3"/><line x1="68" y1="74" x2="172" y2="74" stroke="#7dd3fc" stroke-width="2"/><circle cx="120" cy="88" r="4" fill="#34d399"/><rect x="136" y="46" width="28" height="24" rx="4" fill="#334155"/><text x="150" y="61" font-size="8" fill="#cbd5e1" text-anchor="middle">HIDDEN</text>'
        )
      },
      vision: {
        mode: 'seed',
        category: 'electronics',
        brand: 'Sony',
        colors: ['navy', 'blue'],
        publicTags: ['earbuds', 'charging case', 'navy', 'wireless'],
        altText: 'Dark blue earbuds charging case with distinctive trait area masked for verification',
        piiDetected: false,
        hiddenTraits: ['Silver star sticker on the lid', 'Bottom-left corner scuff mark']
      },
      embedding: null,
      createdAt: hoursAgo(3)
    },
    {
      id: 'item_demo_lost_bottle',
      type: 'lost',
      title: 'Matte Black Insulated Water Bottle (750ml)',
      description: 'Black steel flask left after workshop with a mountain hiking decal near the base.',
      locationName: 'Aurora Auditorium Row C',
      lat: 17.4451,
      lng: 78.3790,
      eventTime: hoursAgo(8),
      reporterName: 'Rohan M.',
      contactHint: 'Main Reception',
      secretHint: 'White mountain decal near the base and orange paracord loop',
      status: 'REPORTED',
      image: {
        mimeType: 'image/svg+xml',
        dataUrl: svgDataUrl(
          '<rect width="240" height="160" rx="16" fill="#090d16"/><rect x="96" y="34" width="48" height="100" rx="10" fill="#1f2937" stroke="#9ca3af" stroke-width="2"/><rect x="106" y="20" width="28" height="16" rx="4" fill="#4b5563"/><polygon points="104,122 116,104 126,116 132,108 138,122" fill="#f9fafb"/>'
        )
      },
      vision: {
        mode: 'seed',
        category: 'accessories',
        brand: 'Hydro',
        colors: ['black', 'white'],
        publicTags: ['water bottle', 'flask', 'black', 'insulated'],
        altText: 'Matte black insulated water bottle with mountain graphic',
        piiDetected: false,
        hiddenTraits: ['White mountain hiking decal near base', 'Orange paracord cap loop']
      },
      embedding: null,
      createdAt: hoursAgo(8)
    },
    {
      id: 'item_demo_found_wallet',
      type: 'found',
      title: 'Brown Leather Cardholder Wallet (PII Redacted)',
      description: 'Found near Cafeteria Entrance. Visible ID/card text automatically flagged and masked for safety.',
      locationName: 'Campus Cafeteria Entrance',
      lat: 17.4422,
      lng: 78.3765,
      eventTime: hoursAgo(2),
      reporterName: 'Campus Volunteer',
      contactHint: 'Student Affairs Office',
      secretHint: 'Metro transit card inside + embossed initials R.V. inside flap',
      status: 'REPORTED',
      image: {
        mimeType: 'image/svg+xml',
        dataUrl: svgDataUrl(
          '<rect width="240" height="160" rx="16" fill="#1c1917"/><rect x="58" y="42" width="124" height="78" rx="10" fill="#78350f" stroke="#d97706" stroke-width="3"/><rect x="74" y="56" width="52" height="28" rx="4" fill="#292524"/><text x="100" y="73" font-size="8" fill="#fbbf24" text-anchor="middle">PII MASKED</text>'
        )
      },
      vision: {
        mode: 'seed',
        category: 'wallet_id',
        brand: '',
        colors: ['brown'],
        publicTags: ['wallet', 'cardholder', 'leather', 'brown'],
        altText: 'Brown leather cardholder wallet with sensitive ID region redacted',
        piiDetected: true,
        hiddenTraits: ['Green metro transit card inside', 'Embossed initials R.V. on inner flap']
      },
      embedding: null,
      createdAt: hoursAgo(2)
    }
  ];

  return { items, matches: [], notifications: [], traces: [] };
}
