import './style.css';
import { Game } from './core/Game';
import { Input } from './core/Input';
import { Loop } from './core/Loop';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const input = new Input();
const game = new Game(canvas, ui, input);
if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
new Loop(
  () => game.update(),
  (alpha) => game.render(alpha),
  () => game.settings.cap60,
).start();
