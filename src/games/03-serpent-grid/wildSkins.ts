import type { WildSpecies } from './wildlife';

export const PLAYER_COLORS = {
  '#5A0B21':'#5A0B21','#871333':'#871333','#320511':'#320511','#E13660':'#E13660',
  '#D62854':'#D62854','#B51B44':'#B51B44','#A1163C':'#A1163C','#F8FAFC':'#F8FAFC',
  '#F45C7F':'#F45C7F','#F25A7E':'#F25A7E','#2B040E':'#2B040E','#F43F5E':'#F43F5E',
  '#99163B':'#99163B','#C8204B':'#C8204B','#E93E6A':'#E93E6A','#F8A0B6':'#F8A0B6',
  '#24030C':'#24030C','#140208':'#140208','#FFFFFF':'#FFFFFF','#E2E8F0':'#E2E8F0',
} as const;
export type SerpentColor = keyof typeof PLAYER_COLORS;
export type SerpentSkin = {colors:Partial<Record<SerpentColor,string>>; bodyWidth:number; headWidth:number; headLength:number; spacing:number; pattern:'diamond'|'band'|'split'|'chevron'};
export const PLAYER_SKIN:SerpentSkin={colors:PLAYER_COLORS,bodyWidth:1,headWidth:1,headLength:1,spacing:1,pattern:'diamond'};
export const WILD_SKINS:Record<WildSpecies,SerpentSkin>={
  ashen:{bodyWidth:0.88,headWidth:0.82,headLength:1.17,spacing:0.85,pattern:'band',colors:{
    '#5A0B21':'#37434B','#871333':'#65747C','#320511':'#20272D','#E13660':'#B5C8CF','#D62854':'#9BAEB7',
    '#B51B44':'#C2CDD0','#A1163C':'#53626E','#F45C7F':'#DCE8EB','#F25A7E':'#D4E1E4','#2B040E':'#11191F',
    '#F43F5E':'#8497B3','#99163B':'#73838D','#C8204B':'#A1B2BA','#E93E6A':'#D2DCE0','#F8A0B6':'#ECF4F6',
    '#24030C':'#101B21','#140208':'#101619','#F8FAFC':'#C9F1F4',
  }},
  amethyst:{bodyWidth:0.97,headWidth:0.96,headLength:1.03,spacing:1.05,pattern:'split',colors:{
    '#5A0B21':'#2E2047','#871333':'#544078','#320511':'#1C1231','#E13660':'#BCA3E4','#D62854':'#9372C8',
    '#B51B44':'#8262B3','#A1163C':'#62488F','#F45C7F':'#C8B1F1','#F25A7E':'#D8C4FA','#2B040E':'#140B24',
    '#F43F5E':'#C4A5F3','#99163B':'#674D96','#C8204B':'#9C79D2','#E93E6A':'#BE9CEB','#F8A0B6':'#E4D5FF',
    '#24030C':'#1B1029','#140208':'#10091F','#F8FAFC':'#BDEEF1',
  }},
  obsidian:{bodyWidth:1.16,headWidth:1.17,headLength:0.95,spacing:1.16,pattern:'chevron',colors:{
    '#5A0B21':'#171D25','#871333':'#303C4B','#320511':'#0B1017','#E13660':'#9BA8BA','#D62854':'#67798E',
    '#B51B44':'#526476','#A1163C':'#303C49','#F45C7F':'#C1CBD9','#F25A7E':'#A9B8CA','#2B040E':'#080D13',
    '#F43F5E':'#9B779C','#99163B':'#3B495A','#C8204B':'#697D91','#E93E6A':'#A7B6C9','#F8A0B6':'#C5D0DD',
    '#24030C':'#080E17','#140208':'#090D13','#F8FAFC':'#F1C7D8',
  }},
};
export function skinColor(skin:SerpentSkin,color:SerpentColor):string{return skin.colors[color]??PLAYER_COLORS[color];}
