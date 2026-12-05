// All coats share the same anatomy, markings, eyes, nose and inner ears.
const orange = {
  base: '#FB923C',
  mid: '#EA580C',
  dark: '#C2410C',
  highlight: '#FDBA74',
  stripe: '#9A3412',
  cream: '#FEF3C7',
  ink: '#29150C',
  innerEar: '#FBCFE8',
  nose: '#F43F5E',
  eyeIris: '#FDE047',
  eyeAlert: '#FEF08A',
  rimLight: 'rgba(254, 243, 199, 0.54)',
  farUpper: '#9A3412',
  farLower: '#B43C0A',
  farPaw: '#FDBA74',
  farStripe: '#7C2D12',
  farOutline: 'rgba(24, 12, 8, 0.45)',
};

function withOutlines(coat: typeof orange) {
  return {
    ...coat,
    outline: coat.ink + 'B8',
    headOutline: coat.ink + 'C7',
    toeLine: coat.farStripe + '73',
    earFold: coat.cream + 'B3',
  };
}

export type FelineCoatPalette = Readonly<ReturnType<typeof withOutlines>>;

export const FELINE_COATS = {
  orange: withOutlines(orange),
  gray: withOutlines({
    ...orange,
    base: '#949CA6', mid: '#717C89', dark: '#535F6E', highlight: '#BAC2CB',
    stripe: '#434F5E', cream: '#D0D5D8', ink: '#252C36', rimLight: '#E2ECF58A',
    farUpper: '#525E6D', farLower: '#64707D', farPaw: '#959FA9', farStripe: '#38424F', farOutline: '#1D263073',
  }),
  white: withOutlines({
    ...orange,
    base: '#F5F2EC', mid: '#D9DADF', dark: '#B5B7C2', highlight: '#FFFCF7',
    stripe: '#C5C5CD', cream: '#FFFEFB', ink: '#777886', rimLight: '#FFFFFF8A',
    farUpper: '#B7BAC6', farLower: '#C9CBD4', farPaw: '#E7E7EA', farStripe: '#A5A8B5', farOutline: '#66697873',
  }),
  black: withOutlines({
    ...orange,
    base: '#353842', mid: '#262831', dark: '#191B22', highlight: '#525663',
    stripe: '#111319', cream: '#43454E', ink: '#101117', rimLight: '#BBC5D996',
    farUpper: '#1B1D24', farLower: '#23252D', farPaw: '#3C404B', farStripe: '#101116', farOutline: '#0B0D1373',
  }),
};

const coats = Object.values(FELINE_COATS);

export function pickFelineCoat(): FelineCoatPalette {
  return coats[Math.floor(Math.random() * coats.length)];
}
