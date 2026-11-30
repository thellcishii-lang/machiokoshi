'use client';

// app/event-admin/[eventId]/site/BlockEditor.tsx
// 特設サイトの説明ブロック編集（トップの説明エリアと説明ページで共用）。
// ブロックの形は lib/event-site.ts の SiteBlock と同じ（初詣・
// スタンプラリーの特設サイトと共通）。検証は保存時にサーバー側
// （normalizeSiteBlocks）で行うため、ここは入力部品の提供に徹し、
// 並び替え・追加・削除だけを面倒見る。
// 画像欄は URL の貼り付けに加えて、特設サイトの画像アップロード
// （site-image、kind=block）でも差し込める。アップロード関数は
// uploadImage prop で受け取り、未指定のときは URL 入力だけになる。
// リンクブロックのリンク先は、このプロジェクトの説明ページ（pageId）か
// 外部 URL（url）のどちらか一方。ページは pages prop で受け取る。
import { useRef, useState } from 'react';
import type { Locale } from '@/lib/i18n';
import { adminText } from '@/lib/ui-text';
import type { SiteBlock } from '@/lib/event-site';

export interface BlockEditorPageOption {
  id: string;
  title: string;
}

const boxStyle: React.CSSProperties = {
  border: '1px solid #E8DCC4',
  borderRadius: 12,
  padding: 12,
  marginTop: 10,
  backgroundColor: '#fffdf8',
};

const inputStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  padding: '9px 10px',
  marginTop: 4,
  border: '1px solid #E8DCC4',
  borderRadius: 10,
  fontSize: 14,
  backgroundColor: '#ffffff',
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12.5,
  fontWeight: 600,
  marginTop: 10,
};

const smallButtonStyle: React.CSSProperties = {
  padding: '6px 12px',
  fontSize: 12.5,
  fontWeight: 700,
  borderRadius: 10,
  border: '1px solid #E8DCC4',
  backgroundColor: '#ffffff',
  cursor: 'pointer',
};

const removeButtonStyle: React.CSSProperties = {
  ...smallButtonStyle,
  border: '1px solid #fca5a5',
  color: '#b91c1c',
};

function emptyBlock(
  type: SiteBlock['type'],
  pages: BlockEditorPageOption[],
): SiteBlock {
  switch (type) {
    case 'text':
      return { type: 'text', text: '' };
    case 'heading-text':
      return { type: 'heading-text', level: 2, heading: '', text: '' };
    case 'image':
      return { type: 'image', imageUrl: '' };
    case 'text-image':
      return {
        type: 'text-image',
        level: 2,
        heading: '',
        text: '',
        imageUrl: '',
        imageSide: 'right',
      };
    case 'images-row':
      return { type: 'images-row', imageUrls: ['', '', ''] };
    case 'link':
      return { type: 'link', label: '', pageId: pages[0]?.id ?? '' };
  }
}

/**
 * 画像URLの入力欄。uploadImage が渡されたときはアップロードボタンも
 * 出し、アップロードした画像の URL をそのまま欄に差し込む
 * （ヒーロー画像・スクラブ画像と同じ作法）。
 */
function ImageUrlField({
  label,
  url,
  locale,
  onChange,
  uploadImage,
}: {
  label: string;
  url: string;
  locale: Locale;
  onChange: (url: string) => void;
  uploadImage?: (file: File) => Promise<string>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !uploadImage) return;
    setUploading(true);
    setError('');
    try {
      onChange(await uploadImage(file));
    } catch {
      setError(adminText(locale, 'heroImageUploadFailed'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <label style={labelStyle}>
        {label}
        <input
          style={inputStyle}
          value={url}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://"
        />
      </label>
      {uploadImage ? (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            style={{ display: 'none' }}
            onChange={handleFile}
          />
          <button
            type="button"
            style={{ ...smallButtonStyle, marginTop: 6 }}
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            {uploading
              ? adminText(locale, 'heroImageUploading')
              : adminText(locale, 'heroImageUploadButton')}
          </button>
          {error ? (
            <p style={{ color: '#b91c1c', fontSize: 12.5, margin: '6px 0 0' }}>
              {error}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function BlockFields({
  block,
  locale,
  pages,
  onChange,
  uploadImage,
}: {
  block: SiteBlock;
  locale: Locale;
  pages: BlockEditorPageOption[];
  onChange: (next: SiteBlock) => void;
  uploadImage?: (file: File) => Promise<string>;
}) {
  const levelSelect = (level: 2 | 3, set: (level: 2 | 3) => void) => (
    <label style={labelStyle}>
      {adminText(locale, 'blockLevelLabel')}
      <select
        style={inputStyle}
        value={level}
        onChange={(e) => set(Number(e.target.value) === 3 ? 3 : 2)}
      >
        <option value={2}>{adminText(locale, 'blockLevel2')}</option>
        <option value={3}>{adminText(locale, 'blockLevel3')}</option>
      </select>
    </label>
  );
  const headingInput = (heading: string, set: (v: string) => void) => (
    <label style={labelStyle}>
      {adminText(locale, 'blockHeadingLabel')}
      <input
        style={inputStyle}
        value={heading}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  const textArea = (text: string, set: (v: string) => void) => (
    <label style={labelStyle}>
      {adminText(locale, 'blockTextLabel')}
      <textarea
        style={{ ...inputStyle, minHeight: 90 }}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  const imageInput = (url: string, set: (v: string) => void) => (
    <ImageUrlField
      label={adminText(locale, 'blockImageUrlLabel')}
      url={url}
      locale={locale}
      onChange={set}
      uploadImage={uploadImage}
    />
  );

  switch (block.type) {
    case 'text':
      return textArea(block.text, (text) => onChange({ ...block, text }));
    case 'heading-text':
      return (
        <>
          {levelSelect(block.level, (level) => onChange({ ...block, level }))}
          {headingInput(block.heading, (heading) =>
            onChange({ ...block, heading }),
          )}
          {textArea(block.text, (text) => onChange({ ...block, text }))}
        </>
      );
    case 'image':
      return imageInput(block.imageUrl, (imageUrl) =>
        onChange({ ...block, imageUrl }),
      );
    case 'text-image':
      return (
        <>
          {levelSelect(block.level, (level) => onChange({ ...block, level }))}
          {headingInput(block.heading, (heading) =>
            onChange({ ...block, heading }),
          )}
          {textArea(block.text, (text) => onChange({ ...block, text }))}
          {imageInput(block.imageUrl, (imageUrl) =>
            onChange({ ...block, imageUrl }),
          )}
          <label style={labelStyle}>
            {adminText(locale, 'blockImageSideLabel')}
            <select
              style={inputStyle}
              value={block.imageSide}
              onChange={(e) =>
                onChange({
                  ...block,
                  imageSide: e.target.value === 'left' ? 'left' : 'right',
                })
              }
            >
              <option value="right">
                {adminText(locale, 'blockImageSideRight')}
              </option>
              <option value="left">
                {adminText(locale, 'blockImageSideLeft')}
              </option>
            </select>
          </label>
        </>
      );
    case 'images-row':
      return (
        <>
          {block.imageUrls.map((url, i) => (
            <ImageUrlField
              key={i}
              label={`${adminText(locale, 'blockImageUrlLabel')} ${i + 1}`}
              url={url}
              locale={locale}
              uploadImage={uploadImage}
              onChange={(next) => {
                const imageUrls = [...block.imageUrls];
                imageUrls[i] = next;
                onChange({ ...block, imageUrls });
              }}
            />
          ))}
        </>
      );
    case 'link': {
      const target = block.url !== undefined ? 'url' : 'page';
      return (
        <>
          <label style={labelStyle}>
            {adminText(locale, 'blockLinkLabelLabel')}
            <input
              style={inputStyle}
              value={block.label}
              onChange={(e) => onChange({ ...block, label: e.target.value })}
            />
          </label>
          <label style={labelStyle}>
            {adminText(locale, 'blockLinkTargetLabel')}
            <select
              style={inputStyle}
              value={target}
              onChange={(e) => {
                if (e.target.value === 'url') {
                  onChange({ type: 'link', label: block.label, url: '' });
                } else {
                  onChange({
                    type: 'link',
                    label: block.label,
                    pageId: pages[0]?.id ?? '',
                  });
                }
              }}
            >
              <option value="page">
                {adminText(locale, 'blockLinkTargetPage')}
              </option>
              <option value="url">
                {adminText(locale, 'blockLinkTargetUrl')}
              </option>
            </select>
          </label>
          {target === 'page' ? (
            <label style={labelStyle}>
              {adminText(locale, 'blockLinkPageLabel')}
              {pages.length > 0 ? (
                <select
                  style={inputStyle}
                  value={block.pageId ?? ''}
                  onChange={(e) =>
                    onChange({
                      type: 'link',
                      label: block.label,
                      pageId: e.target.value,
                    })
                  }
                >
                  {pages.map((page) => (
                    <option key={page.id} value={page.id}>
                      {page.title}
                    </option>
                  ))}
                </select>
              ) : (
                <span
                  style={{ display: 'block', marginTop: 4, color: '#64748b' }}
                >
                  {adminText(locale, 'blockLinkPageEmpty')}
                </span>
              )}
            </label>
          ) : (
            <label style={labelStyle}>
              {adminText(locale, 'blockLinkUrlLabel')}
              <input
                style={inputStyle}
                value={block.url ?? ''}
                placeholder="https://"
                onChange={(e) =>
                  onChange({ type: 'link', label: block.label, url: e.target.value })
                }
              />
            </label>
          )}
        </>
      );
    }
  }
}

const TYPE_LABEL_KEYS = {
  text: 'blockTypeText',
  'heading-text': 'blockTypeHeadingText',
  image: 'blockTypeImage',
  'text-image': 'blockTypeTextImage',
  'images-row': 'blockTypeImagesRow',
  link: 'blockTypeLink',
} as const;

export function BlockEditor({
  blocks,
  locale,
  pages = [],
  onChange,
  uploadImage,
}: {
  blocks: SiteBlock[];
  locale: Locale;
  /** リンクブロックのリンク先候補（このプロジェクトの説明ページ） */
  pages?: BlockEditorPageOption[];
  onChange: (blocks: SiteBlock[]) => void;
  /**
   * 画像のアップロード（site-image、kind=block）。渡されたときだけ
   * 画像欄にアップロードボタンが出る。
   */
  uploadImage?: (file: File) => Promise<string>;
}) {
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div>
      {blocks.map((block, index) => (
        <div key={index} style={boxStyle}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 800 }}>
              {adminText(locale, TYPE_LABEL_KEYS[block.type])}
            </span>
            <span style={{ flex: 1 }} />
            <button
              type="button"
              style={smallButtonStyle}
              onClick={() => move(index, -1)}
              disabled={index === 0}
            >
              ↑
            </button>
            <button
              type="button"
              style={smallButtonStyle}
              onClick={() => move(index, 1)}
              disabled={index === blocks.length - 1}
            >
              ↓
            </button>
            <button
              type="button"
              style={removeButtonStyle}
              onClick={() =>
                onChange(blocks.filter((_, i) => i !== index))
              }
            >
              {adminText(locale, 'blockRemove')}
            </button>
          </div>
          <BlockFields
            block={block}
            locale={locale}
            pages={pages}
            uploadImage={uploadImage}
            onChange={(next) =>
              onChange(blocks.map((b, i) => (i === index ? next : b)))
            }
          />
        </div>
      ))}
      <div
        style={{
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          marginTop: 12,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 600 }}>
          {adminText(locale, 'blockAddLabel')}
        </span>
        {(Object.keys(TYPE_LABEL_KEYS) as Array<SiteBlock['type']>).map(
          (type) => (
            <button
              key={type}
              type="button"
              style={smallButtonStyle}
              onClick={() => onChange([...blocks, emptyBlock(type, pages)])}
            >
              ＋ {adminText(locale, TYPE_LABEL_KEYS[type])}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
