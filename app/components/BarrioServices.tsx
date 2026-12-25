import type { ReactNode } from 'react';
import { Droplets, Grid2X2, Leaf, PaintRoller, Sparkles, Zap } from 'lucide-react';
import type { V6Service } from '../lib/v6Types';

const featured = new Map([
  ['plomeria', Droplets], ['electricidad', Zap], ['limpieza', Sparkles],
  ['pintura', PaintRoller], ['jardin', Leaf],
]);

type Props = {
  services: V6Service[];
  matches: V6Service[];
  searching: boolean;
  expanded: boolean;
  onExpand: (open: boolean) => void;
  onChoose: (service: V6Service) => void;
  label: (service: V6Service) => string;
  fallbackIcon: (slug: string) => ReactNode;
  children: ReactNode;
};

export function BarrioServices({ services, matches, searching, expanded, onExpand, onChoose, label, fallbackIcon, children }: Props) {
  const browse = expanded && !searching;
  const ordered = [
    ...Array.from(featured.keys()).flatMap(slug => services.filter(service => service.slug === slug)),
    ...services.filter(service => !featured.has(service.slug)),
  ];
  const more = ordered.length > 5 && !browse && !searching;
  const visible = searching ? (matches.length ? matches : services) : browse ? matches : ordered.slice(0, 5);

  return (
    <section className="barrio-services">
      <div className="barrio-heading">
        <h2>{searching && matches.length ? 'Resultados' : 'Servicios'}</h2>
        {browse && <button type="button" onClick={() => onExpand(false)}>Ver menos servicios</button>}
      </div>
      {browse && <div className="v6-chip-row">{children}</div>}
      <div className={browse || searching ? 'barrio-list' : 'barrio-grid'}>
        {visible.map(service => {
          const Icon = featured.get(service.slug);
          return (
            <button className="v6-service" type="button" key={service.id} onClick={() => onChoose(service)}>
              <span>{Icon ? <Icon aria-hidden="true" /> : fallbackIcon(service.slug)}</span>
              <strong>{label(service)}</strong>
            </button>
          );
        })}
        {more && <button type="button" aria-label="Ver todos los servicios" className="barrio-more" onClick={() => onExpand(true)}>
          <span><Grid2X2 aria-hidden="true" /></span><strong>Ver todos</strong>
        </button>}
      </div>
      {!visible.length && <p role="status">No hay servicios disponibles en esta sección.</p>}
    </section>
  );
}
