export interface CategoryVisual {
  imageUrl: string;
  accentLabel: string;
}

const CATEGORY_IMAGE_MAP: Array<{ match: RegExp; imageUrl: string; accentLabel: string }> = [
  {
    match: /frame|led/i,
    imageUrl: '/src/assets/images/prod_photo_frame_1797363480200.jpg',
    accentLabel: 'Wall & Desk',
  },
  {
    match: /magic|mug/i,
    imageUrl: '/src/assets/images/prod_custom_mug_1797363481674.jpg',
    accentLabel: 'Ceramic Print',
  },
  {
    match: /t-?shirt|cushion/i,
    imageUrl: '/src/assets/images/prod_tshirt_cushion_1797363482300.jpg',
    accentLabel: 'Fabric Studio',
  },
  {
    match: /keychain|mobile|cover|name/i,
    imageUrl: '/src/assets/images/prod_keychain_cover_1797363481859.jpg',
    accentLabel: 'Everyday Carry',
  },
  {
    match: /wedding|anniversary|birthday|corporate|photo|gift/i,
    imageUrl: '/src/assets/images/prod_gift_hamper_1797363480902.jpg',
    accentLabel: 'Curated Sets',
  },
];

export function getCategoryVisual(slugOrName: string): CategoryVisual {
  const found = CATEGORY_IMAGE_MAP.find((entry) => entry.match.test(slugOrName));
  return (
    found || {
      imageUrl: '/src/assets/images/prod_gift_hamper_1797363480902.jpg',
      accentLabel: 'Custom Gifts',
    }
  );
}
