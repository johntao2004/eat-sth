"use client";

import { useEffect, useState } from "react";
import { getCachedOptionImageUrl, loadOptionImage } from "../lib/image-store";
import { getOptionPhotoPath } from "../lib/option-images";
import type { Option } from "../lib/types";

type OptionVisualProps = {
  option: Pick<Option, "name" | "emoji" | "imageId" | "tags" | "kind" | "brand">;
  className: string;
};

export function OptionVisual({ option, className }: OptionVisualProps) {
  const [loadedImage, setLoadedImage] = useState<{ id: string; url: string } | null>(null);
  const [failedSrc, setFailedSrc] = useState("");
  const imageId = option.imageId;

  useEffect(() => {
    if (!imageId || getCachedOptionImageUrl(imageId)) return;
    let active = true;
    loadOptionImage(imageId)
      .then((url) => {
        if (active && url) setLoadedImage({ id: imageId, url });
      })
      .catch(() => {
        if (active) setFailedSrc(imageId);
      });
    return () => {
      active = false;
    };
  }, [imageId]);

  const customUrl = imageId
    ? getCachedOptionImageUrl(imageId) ?? (loadedImage?.id === imageId ? loadedImage.url : undefined)
    : undefined;
  const fallbackPhoto = getOptionPhotoPath(option);
  const imageSrc = customUrl && failedSrc !== imageId ? customUrl : fallbackPhoto;
  const srcKey = customUrl && failedSrc !== imageId ? imageId : fallbackPhoto;
  const showImage = Boolean(imageSrc && srcKey && failedSrc !== srcKey);

  return (
    <span className={`${className}${showImage ? " has-image" : ""}`} aria-hidden="true">
      {!showImage && <span>{option.emoji}</span>}
      {showImage && imageSrc && srcKey && (
        // Dynamic blob URLs and local category photos render directly for instant swap without optimizer overhead.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageSrc}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(srcKey)}
        />
      )}
    </span>
  );
}
