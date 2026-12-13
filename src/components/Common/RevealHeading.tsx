import { Children, cloneElement, isValidElement, type ReactNode } from 'react';

/** Keep the heading's emphasis and natural wrapping while revealing words in reading order. */
export function RevealHeading({ children, className }: { children: ReactNode; className: string }) {

  function words(content: ReactNode): ReactNode {
    return Children.map(content, child => {
      if (typeof child === 'string') {
        return child.split(/(\s+)/).map((word, key) => {
          if (!word.trim()) return word;
          return <span key={key} className="word-mask"><span className="reveal-word">{word}</span></span>;
        });
      }
      if (isValidElement<{ children?: ReactNode }>(child)) {
        return cloneElement(child, {}, words(child.props.children));
      }
      return child;
    });
  }
  return <h2 className={className + ' reveal-heading'}>{words(children)}</h2>;
}
