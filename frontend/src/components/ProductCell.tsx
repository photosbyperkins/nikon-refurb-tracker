import { useState, type ReactNode } from "react";
import { Mark } from "./Mark";

/** A product's picture, its link to Nikon, its SKU and whatever else describes it. */
export function ProductCell({
  name,
  href,
  sku,
  image,
  details = [],
  children,
}: {
  name: string;
  href: string;
  sku: string;
  /** Leave out for lists without pictures; "" draws the placeholder. */
  image?: string;
  details?: string[];
  children?: ReactNode;
}) {
  return (
    <div className="product">
      {image !== undefined && <Picture src={image} />}
      <div>
        <a className="product-name" href={href} target="_blank" rel="noopener">
          {name}
        </a>
        <p className="product-details">
          <code>{sku}</code>
          {details.filter(Boolean).map((detail) => (
            <span key={detail}>{detail}</span>
          ))}
        </p>
        {children}
      </div>
    </div>
  );
}

function Picture({ src }: { src: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <span className="picture picture-missing">
        <Mark size={24} />
      </span>
    );
  }
  return (
    <img className="picture" src={src} alt="" loading="lazy" onError={() => setBroken(true)} />
  );
}
