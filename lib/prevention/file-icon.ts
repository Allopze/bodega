import {
  FileArchive,
  FileAudio,
  FileCode,
  FileCss,
  FileCsv,
  FileDoc,
  FileHtml,
  FileImage,
  FileJpg,
  FileJs,
  FileMd,
  FilePdf,
  FilePng,
  FilePpt,
  FileSvg,
  FileText,
  FileTs,
  FileTsx,
  FileTxt,
  FileVideo,
  FileXls,
  type IconProps,
} from "@phosphor-icons/react"
import * as React from "react"

export type FileIconDescriptor = {
  Icon: React.ComponentType<IconProps>
  label: string
  /** Color CSS del tema: un `var(--color-*)`, nunca un literal. */
  color: string
}

/*
 * Cuatro familias de color para un documento de prevención —hoja de cálculo,
 * documento, imagen y otro— en vez de un color por extensión: el arcoíris
 * anterior pintaba distinto un `.css` que un `.ts` y salía de la paleta
 * (DESIGN.md § Color, UIUX-142).
 */
const TONE = {
  sheet: "var(--color-success)",
  document: "var(--color-info)",
  image: "var(--color-chart-4)",
  other: "var(--color-text-muted)",
} as const

function byExtension(name: string, fallback: FileIconDescriptor): FileIconDescriptor {
  const ext = name.split(".").pop()?.toLowerCase() ?? ""
  switch (ext) {
    case "pdf":
      return { Icon: FilePdf, label: "PDF", color: "var(--color-danger)" }
    case "doc":
    case "docx":
    case "rtf":
      return { Icon: FileDoc, label: "Word", color: TONE.document }
    case "xls":
    case "xlsx":
    case "ods":
      return { Icon: FileXls, label: "Excel", color: TONE.sheet }
    case "ppt":
    case "pptx":
    case "odp":
      return { Icon: FilePpt, label: "PowerPoint", color: "var(--color-warning)" }
    case "csv":
      return { Icon: FileCsv, label: "CSV", color: TONE.sheet }
    case "txt":
      return { Icon: FileTxt, label: "Texto", color: TONE.other }
    case "md":
    case "markdown":
      return { Icon: FileMd, label: "Markdown", color: "var(--color-text)" }
    case "html":
    case "htm":
      return { Icon: FileHtml, label: "HTML", color: TONE.other }
    case "css":
    case "scss":
    case "sass":
    case "less":
      return { Icon: FileCss, label: "CSS", color: TONE.other }
    case "js":
    case "mjs":
    case "cjs":
      return { Icon: FileJs, label: "JavaScript", color: TONE.other }
    case "ts":
      return { Icon: FileTs, label: "TypeScript", color: TONE.other }
    case "tsx":
    case "jsx":
      return { Icon: FileTsx, label: "React", color: TONE.other }
    case "json":
    case "xml":
    case "yml":
    case "yaml":
      return { Icon: FileCode, label: "Código", color: TONE.other }
    case "zip":
    case "rar":
    case "7z":
    case "tar":
    case "gz":
      return { Icon: FileArchive, label: "Comprimido", color: TONE.other }
    case "mp3":
    case "wav":
    case "ogg":
    case "flac":
    case "m4a":
      return { Icon: FileAudio, label: "Audio", color: TONE.other }
    case "mp4":
    case "mov":
    case "avi":
    case "mkv":
    case "webm":
      return { Icon: FileVideo, label: "Video", color: TONE.other }
    case "svg":
      return { Icon: FileSvg, label: "SVG", color: TONE.image }
    case "png":
      return { Icon: FilePng, label: "PNG", color: TONE.image }
    case "jpg":
    case "jpeg":
      return { Icon: FileJpg, label: "JPEG", color: TONE.image }
    case "gif":
    case "webp":
    case "bmp":
    case "avif":
    case "heic":
      return { Icon: FileImage, label: "Imagen", color: TONE.image }
    default:
      return fallback
  }
}

/**
 * Pick an icon, label and accent color for a stored document. The lookup is
 * MIME-type first (most reliable signal), then extension, then a generic
 * `File` glyph. Designed for the document grid: large duotone, single accent.
 */
export function getFileIcon(input: {
  mimeType?: string | null
  fileName?: string | null
}): FileIconDescriptor {
  const mime = input.mimeType?.toLowerCase() ?? ""
  const name = input.fileName ?? ""

  if (mime === "application/pdf") {
    return { Icon: FilePdf, label: "PDF", color: "var(--color-danger)" }
  }
  if (
    mime === "application/msword" ||
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mime === "application/vnd.oasis.opendocument.text" ||
    mime === "application/rtf"
  ) {
    return { Icon: FileDoc, label: "Word", color: TONE.document }
  }
  if (
    mime === "application/vnd.ms-excel" ||
    mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mime === "application/vnd.oasis.opendocument.spreadsheet"
  ) {
    return { Icon: FileXls, label: "Excel", color: TONE.sheet }
  }
  if (
    mime === "application/vnd.ms-powerpoint" ||
    mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    mime === "application/vnd.oasis.opendocument.presentation"
  ) {
    return { Icon: FilePpt, label: "PowerPoint", color: "var(--color-warning)" }
  }
  if (mime === "text/csv") {
    return { Icon: FileCsv, label: "CSV", color: TONE.sheet }
  }
  if (mime === "text/markdown") {
    return { Icon: FileMd, label: "Markdown", color: "var(--color-text)" }
  }
  if (mime === "text/html") {
    return { Icon: FileHtml, label: "HTML", color: TONE.other }
  }
  if (mime === "text/css") {
    return { Icon: FileCss, label: "CSS", color: TONE.other }
  }
  if (mime === "text/javascript" || mime === "application/javascript") {
    return { Icon: FileJs, label: "JavaScript", color: TONE.other }
  }
  if (mime === "application/typescript") {
    return { Icon: FileTs, label: "TypeScript", color: TONE.other }
  }
  if (mime === "application/json" || mime === "application/xml" || mime === "text/xml") {
    return { Icon: FileCode, label: "Código", color: TONE.other }
  }
  if (mime === "text/plain") {
    return { Icon: FileTxt, label: "Texto", color: TONE.other }
  }
  if (
    mime === "application/zip" ||
    mime === "application/x-rar-compressed" ||
    mime === "application/x-7z-compressed" ||
    mime === "application/x-tar" ||
    mime === "application/gzip"
  ) {
    return { Icon: FileArchive, label: "Comprimido", color: TONE.other }
  }
  if (mime.startsWith("image/svg")) {
    return { Icon: FileSvg, label: "SVG", color: TONE.image }
  }
  if (mime === "image/png") {
    return { Icon: FilePng, label: "PNG", color: TONE.image }
  }
  if (mime === "image/jpeg") {
    return { Icon: FileJpg, label: "JPEG", color: TONE.image }
  }
  if (mime.startsWith("image/")) {
    return { Icon: FileImage, label: "Imagen", color: TONE.image }
  }
  if (mime.startsWith("video/")) {
    return { Icon: FileVideo, label: "Video", color: TONE.other }
  }
  if (mime.startsWith("audio/")) {
    return { Icon: FileAudio, label: "Audio", color: TONE.other }
  }

  return byExtension(name, { Icon: FileText, label: "Archivo", color: TONE.other })
}
