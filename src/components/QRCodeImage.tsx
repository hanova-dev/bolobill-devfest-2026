import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface QRCodeImageProps {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
}

/**
 * High-contrast scannable QR code (Level M, quiet zone margin 4, dark on white, min 240px recommended).
 */
export function QRCodeImage({
  value,
  size = 260,
  alt = "QR Code",
  className = "",
}: QRCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      errorCorrectionLevel: "M",
      margin: 4,
      width: Math.max(240, size),
      color: {
        dark: "#000000",
        light: "#FFFFFF",
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className={`bg-white border border-rule rounded-xl flex items-center justify-center mx-auto ${className}`}
        style={{ width: size, height: size }}
        aria-label={alt}
      />
    );
  }

  return (
    <img
      src={dataUrl}
      alt={alt}
      width={size}
      height={size}
      className={`bg-white rounded-xl block mx-auto thermal-print-qr ${className}`}
      style={{ width: size, height: size, maxWidth: "100%" }}
    />
  );
}
