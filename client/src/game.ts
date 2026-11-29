export type Role = 'HONEST_COP' | 'CROOKED_COP' | 'THIEF' | 'DEALER';
export const roles = { HONEST_COP: 'Honest Cop', CROOKED_COP: 'Crooked Cop', THIEF: 'Thief', DEALER: 'Dealer' };
export const phases = { LOBBY: 'Room lobby', ROLE_REVEAL: 'Role reveal', THIEF_SPAWN: 'Choose a hideout', THIEF_MOVE: 'Thieves move',
  CROOKED_PING: 'Updating intel', COPS_DISCUSS_AND_MOVE: 'Discuss & move', ROUND_SUMMARY: 'Round summary', GAME_OVER: 'Game over' };
interface BaseState {
  code: string; version: number; playerId: string; hostId: string; mode: 'AUTO' | 'MODERATOR';
  roster: { id: string; name: string }[]; settings: { rounds: number | null; turnSeconds: number }; banner: string;
}
export interface Match extends BaseState {
  phase: Exclude<keyof typeof phases,'LOBBY'>; round: number; rules: { rounds: number; target: number };
  deadline: number | null; paused: boolean; remainingMs: number | null; copNodes: string[];
  self: { role: Role; node: string | null; captured: boolean; ready: boolean; choices: string[]; locked: boolean;
    arrestBlocked: boolean; clue: { round: number; result: string } | null };
  pieces?: string[]; allies?: string[]; intel?: string[]; thiefNodes?: string[]; canUndo?: boolean;
  latestPing?: { round: number; nodes: string[] };
  reveal?: { id: string; role: Role; node: string | null; captured: boolean; path: string[] }[];
  summary: { round: number; remaining: number; arrests: string[]; districts: string[] } | null;
  winner: { team: string; reason: 'CAPTURE' | 'PIECES' | 'SURVIVAL' } | null;
}
export type Lobby = BaseState & { phase: 'LOBBY' };
export type Room = Lobby | Match;
export type Send = (type: string, fields?: Record<string, unknown>) => void;

