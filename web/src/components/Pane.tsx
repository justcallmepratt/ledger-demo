import { useId } from 'react';

/** A bordered terminal pane with a title bar. Renders a labelled <section>. */
export function Pane({
  title,
  level = 2,
  actions,
  footer,
  children,
  bodyless = false,
  className,
}: {
  title: string;
  level?: 2 | 3;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  /** Children are rendered without the padded body (for tables that run edge to edge). */
  bodyless?: boolean;
  className?: string;
}) {
  const id = useId();
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <section className={className ? `pane ${className}` : 'pane'} aria-labelledby={id}>
      <div className="pane__head">
        <Heading id={id}>{title}</Heading>
        {actions}
      </div>
      {bodyless ? children : <div className="pane__body">{children}</div>}
      {footer ? <div className="pane__foot">{footer}</div> : null}
    </section>
  );
}
