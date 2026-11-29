export interface Character {id:number;name:string;image:string;animeTitle:string}
export interface Player {id:string;name:string;alive:boolean;connected:boolean;secretCharacterId?:number}
export interface Question {targetId:string;text:string;answer:string|null;actorId?:string;canAnswer?:boolean}
export interface Result {id:number;correct:boolean;characterId:number;targetId?:string;actorId?:string}
export interface Room {
  code:string;phase:'LOBBY'|'CHARACTER_REVEAL'|'ACTIVE_TURN'|'AWAITING_ANSWER'|'SHOWDOWN'|'GAME_OVER';
  version:number;hostId:string;mode:'CLASSIC_DUEL'|'BATTLE_ROYALE'|'TARGET_RING';loading:boolean;
  settings:{mode:'BATTLE_ROYALE'|'TARGET_RING';pacing:'TEXT'|'VOICE';roster:{preset?:string;animeIds?:number[]}};
  board:Character[];players:Player[];turnId:string|null;deadline:number|null;winnerId:string|null;winnerName?:string|null;currentTargetId?:string;
  draw:boolean;
  self:{id:string;secretCharacterId:number|null;flips:Record<string,number[]>;skip:number;ready:boolean;alert:string|null;guessUsed:boolean};
  question?:Question;history:Question[];events:{type:string;playerId?:string;characterId?:number}[];
  showdown?:{characterId:number;actorId?:string;targetId?:string;deadline:number};lastResult:Result|null;
  awards?:{sharpest:string|null;fastest:string|null;streaks:{id:string;count:number}[]};
}
export type Send=(type:string,fields?:Record<string,unknown>)=>void;
export interface Anime {id:number;title:string;image?:string}

