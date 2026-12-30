import kitten from "./assets/coast/cat.webp";
import puppy from "./assets/coast/dog.webp";
import type { UsService } from "../src/core/service";

export const pets = [kitten, puppy] as const;

export function petFor(service: UsService, user = service.userId) {
  return service.space?.members.indexOf(user) === 1 ? puppy : kitten;
}

export function Duo() {
  return <span className="coast-duo" aria-hidden="true">{pets.map(src => <img key={src} src={src} alt="" />)}</span>;
}

export function Signature() {
  return <span className="coast-logo" aria-hidden="true">Us.<svg viewBox="0 0 94 32" fill="none">
    <path d="M6 24Q26 33 48 15C59 4 48 0 42 9S50 31 76 14" stroke="currentColor" strokeWidth="4.4" strokeLinecap="round"/>
    <circle cx="84" cy="10" r="6.2" fill="#ff6a36" /></svg></span>;
}

export function Spark() {
  return <svg className="coast-spark" viewBox="0 0 34 42" aria-hidden="true"><path d="M17 1Q19 18 33 20Q19 22 17 41Q15 22 1 20Q15 18 17 1Z" fill="#ff6a36" stroke="#ff6a36" strokeWidth="2" strokeLinejoin="round"/></svg>;
}
