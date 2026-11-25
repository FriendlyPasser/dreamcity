import { type Building, type City } from './core';
import { cleanDistrictName, DISTRICT_NAMES, DISTRICT_NAME_MAX, type District, type DistrictName } from './districts';
import { zh } from './i18n';

export function syncDistrictCard(body: HTMLElement, city: City, b: Building, districts: readonly District[], names: readonly DistrictName[], save: (block: number, name: string) => void) {
 if (b.wild) return;
 const block = city.blockOf(b.x+b.w/2, b.y+b.d/2), character = districts.find(d => d.block === block);
 const automatic = character ? DISTRICT_NAMES[character.kind] : zh('未命名');
 const custom = names.find(d => d.block === block)?.name ?? '';
 let form = body.querySelector<HTMLFormElement>('#district-card');
 if (!form) {
  form = document.createElement('form');
  form.id = 'district-card';
  form.className = 'row city-name-row';
  form.innerHTML = `<label for="district-name">${zh('町名')}</label><input id="district-name" type="text" maxlength="${2*DISTRICT_NAME_MAX}" autocomplete="off" spellcheck="false" title="${zh('留空并保存可恢复自动町名')}"><button type="submit" class="btn-text">${zh('保存町名')}</button>`;
  const field = form.querySelector<HTMLInputElement>('#district-name')!;
  form.addEventListener('submit', e => {
   e.preventDefault();
   field.value = cleanDistrictName(field.value); save(block, field.value);
  });
  body.firstElementChild?.after(form);
 }
 const input = form.querySelector<HTMLInputElement>('#district-name')!;
 input.placeholder = automatic;
 if (form.dataset.custom !== custom && !form.contains(document.activeElement)) {
  form.dataset.custom = custom;
  input.value = custom;
 }
}
