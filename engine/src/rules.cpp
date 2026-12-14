#include "rules.h"

#include <stdexcept>

namespace mahjong {

int raise_bonus_han(int stake) {
  if (stake < 1000 || stake % 1000 != 0) {
    throw std::invalid_argument(
        "Raise stake must be a positive multiple of 1000 points.");
  }

  int multiplier = stake / 1000;
  if ((multiplier & (multiplier - 1)) != 0) {
    throw std::invalid_argument(
        "Raise stake must be 1000 points times a power of two.");
  }

  int doublings = 0;
  while (multiplier >= 2) {
    multiplier /= 2;
    ++doublings;
  }
  return doublings * 2;
}

WallConfig wall_config(int player_count) {
  if (player_count != 3 && player_count != 4) {
    throw std::invalid_argument("Player count must be 3 or 4.");
  }

  const int columns = player_count == 4 ? 17 : 18;
  const int rows = 2;
  const int tiles_per_player = columns * rows;
  return WallConfig{columns, rows, tiles_per_player,
                    tiles_per_player * player_count};
}

}  // namespace mahjong
