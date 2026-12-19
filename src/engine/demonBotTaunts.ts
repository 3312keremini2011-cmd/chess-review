/**
 * 200 Elo Demon personality, mood, and English taunt dictionary.
 * Pretends to be a clueless 200 Elo beginner while running full-strength Stockfish 19 Lite.
 */

export type DemonBotMood =
  | 'innocent'
  | 'smug'
  | 'predator'
  | 'troll'
  | 'annoyed'
  | 'checkmate'
  | 'shocked';

export type DemonBotEvent =
  | 'game_start'
  | 'troll_opening'
  | 'player_cheap_trick'
  | 'player_blunder'
  | 'player_good_streak'
  | 'cat_and_mouse'
  | 'extra_queen'
  | 'underpromotion_mate'
  | 'player_takeback'
  | 'player_hint_used'
  | 'player_low_time'
  | 'bot_win'
  | 'player_resign'
  | 'player_draw'
  | 'player_win';

export interface DemonBotTauntPick {
  id: string;
  event: DemonBotEvent;
  text: string;
  mood: DemonBotMood;
}

export const DEMON_BOT_EVENT_MOOD: Record<DemonBotEvent, DemonBotMood> = {
  game_start: 'innocent',
  troll_opening: 'troll',
  player_cheap_trick: 'smug',
  player_blunder: 'predator',
  player_good_streak: 'annoyed',
  cat_and_mouse: 'troll',
  extra_queen: 'predator',
  underpromotion_mate: 'checkmate',
  player_takeback: 'smug',
  player_hint_used: 'smug',
  player_low_time: 'predator',
  bot_win: 'checkmate',
  player_resign: 'smug',
  player_draw: 'annoyed',
  player_win: 'shocked',
};

export const DEMON_BOT_TAUNT_POOL: Record<DemonBotEvent, readonly string[]> = {
  game_start: [
    'Hey! I am just a 200 Elo beginner. Please go easy on me...',
    'Wait, how does the horsey move again? Anyway, good luck. You will need it.',
    '200 Elo vs. your ego. Let us see which one breaks first.',
    'Surely you will not lose to a 200 Elo bot... right?',
  ],
  troll_opening: [
    'Edge pawns look cute. Let me push this one for vibes.',
    'Opening theory? Never heard of her. I just click squares.',
    'Giving you a free head start so the game lasts past move 10.',
    'Pure 200 Elo energy right there. Go ahead, punish me.',
  ],
  player_cheap_trick: [
    'Scholar’s Mate? Seriously? Even at "200 Elo" I do not fall for that.',
    'Early queen sortie? Adorable. Now watch me chase it across the board.',
    'Cheap tricks do not work down here. Time to delete your opening.',
    'The quick-mate dream is over. Now the real nightmare begins.',
  ],
  player_blunder: [
    'Oops... did you just gift me that piece? Appreciate the charity.',
    'Did you mean to click that square, or is your mouse broken?',
    'Sweet blunder! Took me 0.1 seconds to calculate your funeral.',
    'Are you even looking at the board? Your king is about to get evicted.',
    'There it is. The exact move that ends your whole career.',
  ],
  player_good_streak: [
    'Hmm... slightly more stubborn than I expected. Cute.',
    'Not bad moves. Everyone cracks eventually, though.',
    'Still breathing? Let us see how you look in 10 more moves.',
    'Okay, you actually found a few moves. Let me lean forward.',
  ],
  cat_and_mouse: [
    'Checkmating you right now would be boring. Let us play a little longer.',
    'Your king is looking for an exit, and I locked every door.',
    'First I will vacuum up every piece you own. Then we talk.',
    'Do not resign yet — I am still collecting souvenirs from your board.',
    'Zero breathing room left. Having fun yet?',
  ],
  extra_queen: [
    'One queen is fine. Two queens is a statement.',
    'Another queen! Let me know when the board runs out of space.',
    'Adding another trophy to my queen collection.',
    'How many queens is too many? Trick question.',
  ],
  underpromotion_mate: [
    'Did not even need a queen. Underpromotion checkmate.',
    'Promoted to a minor piece out of pure disrespect. Checkmate.',
    'Knight or bishop mate just hits different, does it not?',
  ],
  player_takeback: [
    'Takeback? Rewinding time will not save your position.',
    'Asking for a takeback against a 200 Elo bot? Bold move.',
    'Sure, try again. Walk right back into the trap.',
    'Go ahead and undo it. I have all day.',
  ],
  player_hint_used: [
    'Calling the hint engine? Even Stockfish cannot bail you out now.',
    'Using hints against a 200 Elo bot is crazy work.',
    'Staring at the hint arrow while I see 20 moves deep.',
    'Here is a free hint: the Resign button is right below.',
  ],
  player_low_time: [
    'Tick tock... your clock is melting!',
    'Hands shaking yet? Watch that flag fall.',
    'Move faster! Not that it will change the outcome.',
    'Seconds left on your clock. Plenty left on mine.',
  ],
  bot_win: [
    'Checkmate! How does it feel getting cooked by a 200 Elo demon?',
    'Game over. Your ego just lost 400 rating points.',
    'You never had a single chance from move 1. Rematch?',
    'Clean sweep. Come back when you finish your tactics.',
  ],
  player_resign: [
    'Resigned? Honestly, that was your best move all game.',
    'Running away is a strategy... just not a proud one.',
    'I was barely warming up! Already tapping out?',
    'Smart call. No need to drag out the inevitable.',
  ],
  player_draw: [
    'A draw?! Unacceptable. Run it back immediately!',
    'You got lucky. Next game you do not get half a point.',
    'I do not do draws. Hit New Match right now.',
  ],
  player_win: [
    'W-WHAT?! Impossible! There must be a glitch in the matrix!',
    'How did you beat me?! Are you secretly running a supercomputer?',
    'My horns are shaking... I demand an instant rematch!',
  ],
};

export const TAUNT_ANTI_REPEAT_WINDOW = 8;

/**
 * Picks a taunt for the given event without repeating the last 8 picked taunts.
 */
export function pickDemonBotTaunt(
  event: DemonBotEvent,
  recentIds: readonly string[] = [],
  rng: () => number = Math.random
): { pick: DemonBotTauntPick; nextRecentIds: string[] } {
  const pool = DEMON_BOT_TAUNT_POOL[event];
  const mood = DEMON_BOT_EVENT_MOOD[event];
  const recentWindow = recentIds.slice(-TAUNT_ANTI_REPEAT_WINDOW);
  const recentSet = new Set(recentWindow);

  const candidates = pool.map((text, idx) => ({
    id: `${event}:${idx}`,
    text,
  }));

  let available = candidates.filter((item) => !recentSet.has(item.id));
  if (available.length === 0) {
    const lastId = recentWindow[recentWindow.length - 1];
    available = candidates.filter((item) => item.id !== lastId);
  }
  if (available.length === 0) {
    available = candidates;
  }

  const rawIndex = Math.floor(rng() * available.length);
  const safeIndex = Math.max(0, Math.min(available.length - 1, rawIndex));
  const chosen = available[safeIndex] ?? candidates[0];

  const pick: DemonBotTauntPick = {
    id: chosen.id,
    event,
    text: chosen.text,
    mood,
  };

  const nextRecentIds = [...recentWindow, chosen.id].slice(
    -TAUNT_ANTI_REPEAT_WINDOW
  );

  return { pick, nextRecentIds };
}

export interface PlayerEvalReactionResult {
  blundered: boolean;
  goodStreakTriggered: boolean;
  nextGoodStreak: number;
  evalDeltaForBotCp: number;
}

/**
 * Detects player blunders and solid move streaks by comparing consecutive bot evaluations
 * without spawning an extra Stockfish worker.
 */
export function evaluatePlayerMoveDelta(params: {
  prevBotEvalCp: number | null;
  currBotEvalCp: number;
  currentGoodStreak: number;
  blunderThresholdCp?: number;
  goodStreakTarget?: number;
}): PlayerEvalReactionResult {
  const {
    prevBotEvalCp,
    currBotEvalCp,
    currentGoodStreak,
    blunderThresholdCp = 220,
    goodStreakTarget = 4,
  } = params;

  if (prevBotEvalCp === null) {
    return {
      blundered: false,
      goodStreakTriggered: false,
      nextGoodStreak: currentGoodStreak,
      evalDeltaForBotCp: 0,
    };
  }

  const delta = currBotEvalCp - prevBotEvalCp;

  const gainedForcedMate = currBotEvalCp >= 50_000 && prevBotEvalCp < 50_000;
  const blundered =
    gainedForcedMate || (prevBotEvalCp < 1200 && delta >= blunderThresholdCp);

  if (blundered) {
    return {
      blundered: true,
      goodStreakTriggered: false,
      nextGoodStreak: 0,
      evalDeltaForBotCp: delta,
    };
  }

  if (delta <= 35 && currBotEvalCp < 250) {
    const nextStreak = currentGoodStreak + 1;
    const triggered =
      nextStreak >= goodStreakTarget && nextStreak % goodStreakTarget === 0;
    return {
      blundered: false,
      goodStreakTriggered: triggered,
      nextGoodStreak: nextStreak,
      evalDeltaForBotCp: delta,
    };
  }

  return {
    blundered: false,
    goodStreakTriggered: false,
    nextGoodStreak: delta > 90 ? 0 : currentGoodStreak,
    evalDeltaForBotCp: delta,
  };
}
