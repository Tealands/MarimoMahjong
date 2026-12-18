export const ROOM_PASSWORD_MAX_LENGTH = 64;

export interface PrivateRoomOptions {
  password: string;
  spectatorPasswordRequired: boolean;
}

export interface PublicRoomOptions {
  password: string;
  playerPasswordRequired: boolean;
  spectatorPasswordRequired: boolean;
}
