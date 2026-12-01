import { registerCore } from './flow';
import { BUILTIN_PRESETS } from './presets';
import { registerPreset, registerRole } from './registry';
import { guard } from './roles/guard';
import { hunter } from './roles/hunter';
import { idiot } from './roles/idiot';
import { seer } from './roles/seer';
import { villager } from './roles/villager';
import { werewolf } from './roles/werewolf';
import { witch } from './roles/witch';
import { mirrorMaiden } from './roles/mirror-maiden';
import { awakenedWolf } from './roles/awakened-wolf';
import { miracleMerchant } from './roles/miracle-merchant';
import { wolfKing } from './roles/wolf-king';
import { whiteWolfKing } from './roles/white-wolf-king';
import { wolfBeauty } from './roles/wolf-beauty';
import { demonHunter } from './roles/demon-hunter';
import { bloodMoonApostle } from './roles/blood-moon-apostle';
import { nightmare } from './roles/nightmare';
import { gargoyle } from './roles/gargoyle';
import { gravekeeper } from './roles/gravekeeper';
import { dreamCatcher } from './roles/dream-catcher';
import { wolfWitch } from './roles/wolf-witch';
import { pureWhiteMaiden } from './roles/pure-white-maiden';
import { cupid } from './roles/cupid';
import { admirer } from './roles/admirer';
import { timeWolfQueen } from './roles/time-wolf-queen';
import { crow } from './roles/crow';
import { knight } from './roles/knight';
import { registerLuckyAbilities } from './lucky-abilities';

export const BUILTIN_ROLES = [werewolf, villager, seer, witch, hunter, guard, idiot, mirrorMaiden, awakenedWolf, miracleMerchant, wolfKing, whiteWolfKing, wolfBeauty, knight, dreamCatcher, gargoyle, gravekeeper, nightmare, demonHunter, bloodMoonApostle, wolfWitch, pureWhiteMaiden, cupid, admirer, timeWolfQueen, crow];

let registered = false;

export function registerBuiltins(): void {
  if (registered) return;
  registered = true;
  registerCore();
  registerLuckyAbilities();
  for (const role of BUILTIN_ROLES) registerRole(role);
  for (const preset of BUILTIN_PRESETS) registerPreset(preset);
}
