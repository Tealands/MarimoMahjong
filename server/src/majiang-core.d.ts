declare module "@kobalab/majiang-core" {
  export class Shoupai {
    static fromString(tiles: string): Shoupai;
  }

  export function rule(options?: Record<string, unknown>): Record<string, unknown>;

  export namespace Util {
    function hule_param(options: Record<string, unknown>): unknown;
    function hule(hand: Shoupai, ronTile: string | null, parameters: unknown): {
      hupai?: { name: string; fanshu: number | string }[];
      fu?: number;
      fanshu?: number;
      damanguan?: number;
      defen: number;
      fenpei?: number[];
    } | undefined;
  }
}
