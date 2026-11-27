// 玩具清单：新增款式只需写一个继承 BaseToy 的类，并加到这里。
import { SaltedEggToy } from './SaltedEggToy.js';
import { StrawberryToy } from './StrawberryToy.js';
import { EggTartToy } from './EggTartToy.js';
import { JellyToy } from './JellyToy.js';
import { BunToy } from './BunToy.js';

export const TOYS = [SaltedEggToy, StrawberryToy, EggTartToy, JellyToy, BunToy];
export const DEFAULT_TOY = 'egg';
