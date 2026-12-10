import { heightOf } from '../src/art';
import { expect, viewport, type Game } from './fixtures';

export async function clickBuildingRoof(game: Game, { x, y, w, d }: { x: number; y: number; w: number; d: number }) {
 const zoom = 1.2;
 await game.look(x + w / 2, y + d / 2, zoom);
 const roof = await game.page.evaluate(([x, y]) => (window as any).dreamcity.skylineRoof(x, y) as { shown: number } | null, [x, y]);
 expect(roof, 'target building is rendered').not.toBeNull();
 const { width, height } = viewport(game.page);
 await game.page.mouse.click(width / 2, height / 2 - heightOf({ floors: roof!.shown }) * zoom + 1);
}
