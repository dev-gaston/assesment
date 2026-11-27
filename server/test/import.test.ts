import { beforeAll, describe, expect, it } from 'vitest';
import { plainTextToHtml } from '../src/services/importer.js';
import { ALICE, loginAs, makeDocx, setupApp, type TestApp } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

describe('file import', () => {
  let t: TestApp;
  let alice: Agent;

  beforeAll(async () => {
    t = await setupApp();
    alice = await loginAs(t.app, ALICE);
  });

  const upload = (name: string, content: Buffer | string) =>
    alice.post('/api/documents/import').attach('file', Buffer.from(content), name);

  it('turns a .txt file into a new document titled after the file', async () => {
    const res = await upload('meeting-notes.txt', 'Line one\nline two\n\nSecond <para>').expect(201);
    expect(res.body.document).toMatchObject({
      title: 'meeting-notes',
      role: 'owner',
      content: '<p>Line one<br />line two</p><p>Second &lt;para&gt;</p>',
    });
    // It is a real persisted document.
    const list = (await alice.get('/api/documents')).body.owned;
    expect(list.some((d: { id: string }) => d.id === res.body.document.id)).toBe(true);
  });

  it('converts Markdown structure and sanitises embedded HTML', async () => {
    const md = '# Heading\n\nSome **bold** and _italic_.\n\n- a\n- b\n\n1. one\n\n<script>alert(1)</script>';
    const { document } = (await upload('readme.md', md).expect(201)).body;
    expect(document.content).toContain('<h1>Heading</h1>');
    expect(document.content).toContain('<strong>bold</strong>');
    expect(document.content).toContain('<em>italic</em>');
    expect(document.content).toMatch(/<ul>\s*<li>a<\/li>/);
    expect(document.content).toContain('<ol>');
    expect(document.content).not.toContain('script');
  });

  it('converts .docx headings, bold and underline', async () => {
    const docx = await makeDocx(`
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quarterly Report</w:t></w:r></w:p>
      <w:p>
        <w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Bold </w:t></w:r>
        <w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>underlined</w:t></w:r>
      </w:p>`);
    const res = await upload('Report.docx', docx).expect(201);
    expect(res.body.document.title).toBe('Report');
    expect(res.body.document.content).toContain('<h1>Quarterly Report</h1>');
    expect(res.body.document.content).toContain('<strong>Bold </strong>');
    expect(res.body.document.content).toContain('<u>underlined</u>');
  });

  it('rejects unsupported extensions with 415', async () => {
    const res = await upload('photo.png', 'x').expect(415);
    expect(res.body.error.message).toMatch(/Supported: .txt, .md/);
  });

  it('rejects binary content disguised as text', async () => {
    await upload('evil.txt', Buffer.from([0xff, 0xfe, 0xfd, 0x00])).expect(400);
  });

  it('rejects a fake .docx that is not a zip', async () => {
    const res = await upload('fake.docx', 'hello').expect(400);
    expect(res.body.error.message).toMatch(/not a valid \.docx/);
  });

  it('rejects empty files and missing uploads', async () => {
    await upload('empty.txt', '').expect(400);
    await alice.post('/api/documents/import').expect(400);
  });

  it('enforces the upload size limit', async () => {
    await upload('big.txt', Buffer.alloc(6 * 1024 * 1024, 'a')).expect(413);
  });

  it('converts without persisting via /imports/convert', async () => {
    const before = (await alice.get('/api/documents')).body.owned.length;
    const res = await alice
      .post('/api/imports/convert')
      .attach('file', Buffer.from('## Sub'), 'snippet.md')
      .expect(200);
    expect(res.body.html).toBe('<h2>Sub</h2>');
    expect((await alice.get('/api/documents')).body.owned.length).toBe(before);
  });

  it('plainTextToHtml normalises CRLF line endings', () => {
    expect(plainTextToHtml('a\r\nb\r\n\r\nc')).toBe('<p>a<br>b</p><p>c</p>');
  });
});
