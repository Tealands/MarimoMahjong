#include "rules.h"

#include <cassert>
#include <stdexcept>

int main() {
  assert(mahjong::raise_bonus_han(1000) == 0);
  assert(mahjong::raise_bonus_han(2000) == 2);
  assert(mahjong::raise_bonus_han(4000) == 4);
  assert(mahjong::raise_bonus_han(8000) == 6);
  assert(mahjong::raise_bonus_han(16000) == 8);

  // 2の累乗以外の倍率（3000, 5000, 6000点等）は不正とする。
  for (const int invalid_stake : {0, 999, 1001, -1000, 3000, 5000, 6000}) {
    try {
      mahjong::raise_bonus_han(invalid_stake);
      assert(false && "invalid raise stake should throw");
    } catch (const std::invalid_argument&) {
    }
  }

  const mahjong::WallConfig four = mahjong::wall_config(4);
  assert(four.columns_per_player == 17);
  assert(four.rows == 2);
  assert(four.tiles_per_player == 34);
  assert(four.total_tiles == 136);

  const mahjong::WallConfig three = mahjong::wall_config(3);
  assert(three.columns_per_player == 18);
  assert(three.rows == 2);
  assert(three.tiles_per_player == 36);
  assert(three.total_tiles == 108);

  for (const int invalid_players : {0, 1, 2, 5}) {
    try {
      mahjong::wall_config(invalid_players);
      assert(false && "invalid player count should throw");
    } catch (const std::invalid_argument&) {
    }
  }
}
