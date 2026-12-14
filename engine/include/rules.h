#pragma once

namespace mahjong {

// レイズ麻雀: 供託額は1000点×2の累乗のみ。2倍ごとに+2翻。
int raise_bonus_han(int stake);

struct WallConfig {
  int columns_per_player;  // 1人あたりの幅（枚）
  int rows;                // 段数
  int tiles_per_player;    // columns_per_player * rows
  int total_tiles;         // tiles_per_player * プレイヤー数
};

// 手積麻雀: 四麻は17枚×2段/人（計136枚）、三麻は18枚×2段/人（計108枚）。
WallConfig wall_config(int player_count);

}  // namespace mahjong
