import assert from 'node:assert/strict';

const API_URL = (process.env.API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const RUN_ID = Date.now().toString(36);
const PASSWORD = 'Password123!';

const USERS = {
  alice: `alice_${RUN_ID}`,
  bob: `bob_${RUN_ID}`,
  carol: `carol_${RUN_ID}`,
};

async function request(path, { method = 'GET', token, json, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(`${API_URL}${path}`, { method, headers, body });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: res.status, headers: res.headers, data };
}

async function uploadFile(token, { name, mime, bytes, folderId = null }) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), name);
  const query = folderId ? `?folderId=${folderId}` : '';
  return request(`/files${query}`, { method: 'POST', token, body: form });
}

async function waitForReady(token, fileId, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await request(`/files/${fileId}`, { token });
    assert.equal(res.status, 200, `Error consultando archivo ${fileId}`);
    const { status } = res.data.file;
    if (status === 'ready') return res.data.file;
    if (status === 'failed' || status === 'cancelled') {
      throw new Error(`El archivo ${fileId} terminó en estado inesperado: ${status}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timeout esperando a que el archivo ${fileId} pase a ready`);
}

async function downloadBytes(token, fileId) {
  const res = await fetch(`${API_URL}/files/${fileId}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return {
    status: res.status,
    disposition: res.headers.get('content-disposition') ?? '',
    bytes: new Uint8Array(await res.arrayBuffer()),
  };
}

function step(title) {
  console.log(`\n==> ${title}`);
}

async function main() {
  step('1. Healthcheck de API, PostgreSQL, S3 y SQS');
  const health = await request('/health');
  assert.equal(health.status, 200, `Healthcheck falló: ${JSON.stringify(health.data)}`);
  assert.deepEqual(health.data, { ok: true, db: 'ok', bucket: 'ok', queue: 'ok' });
  console.log('OK:', health.data);

  step('2. Registro y login de 3 usuarios (alice, bob, carol) + validación 401/409');
  const tokens = {};
  for (const [alias, username] of Object.entries(USERS)) {
    const reg = await request('/auth/register', {
      method: 'POST',
      json: { username, password: PASSWORD },
    });
    assert.equal(reg.status, 201, `Registro falló para ${alias}`);
    assert.ok(reg.data.token);
    tokens[alias] = reg.data.token;
  }

  const dup = await request('/auth/register', {
    method: 'POST',
    json: { username: USERS.alice, password: PASSWORD },
  });
  assert.equal(dup.status, 409);

  const badLogin = await request('/auth/login', {
    method: 'POST',
    json: { username: USERS.alice, password: 'wrong-password' },
  });
  assert.equal(badLogin.status, 401);

  const meValid = await request('/auth/me', { token: tokens.alice });
  assert.equal(meValid.status, 200);
  assert.equal(meValid.data.user.username, USERS.alice);

  const meInvalid = await request('/auth/me', { token: 'token-invalido' });
  assert.equal(meInvalid.status, 401);
  console.log(`Usuarios creados: ${Object.values(USERS).join(', ')}`);

  step('3. Creación de carpetas anidadas y verificación de breadcrumb');
  const rootFolder = await request('/folders', {
    method: 'POST',
    token: tokens.alice,
    json: { name: 'Proyecto Demo', parentId: null },
  });
  assert.equal(rootFolder.status, 201);
  const projectId = rootFolder.data.folder.id;

  const subFolder = await request('/folders', {
    method: 'POST',
    token: tokens.alice,
    json: { name: 'Multimedia', parentId: projectId },
  });
  assert.equal(subFolder.status, 201);
  const subFolderId = subFolder.data.folder.id;

  const subContents = await request(`/folders/${subFolderId}/contents`, { token: tokens.alice });
  assert.equal(subContents.status, 200);
  assert.deepEqual(
    subContents.data.path.map((p) => p.name),
    ['Proyecto Demo', 'Multimedia']
  );
  console.log('Carpetas creadas y ruta verificada:', subContents.data.path.map((p) => p.name).join(' > '));

  step('4. Subida de archivos de cada tipo (imágenes, audio, video, documentos) vía cola SQS -> S3');
  const samples = [
    { name: 'foto.png', mime: 'image/png', bytes: Buffer.from('PNG_SAMPLE_CONTENT') },
    { name: 'imagen.jpg', mime: 'image/jpeg', bytes: Buffer.from('JPG_SAMPLE_CONTENT') },
    { name: 'retrato.jpeg', mime: 'image/jpeg', bytes: Buffer.from('JPEG_SAMPLE_CONTENT') },
    { name: 'banner.webp', mime: 'image/webp', bytes: Buffer.from('WEBP_SAMPLE_CONTENT') },
    { name: 'captura.raw', mime: 'image/x-panasonic-raw', bytes: Buffer.from('RAW_SAMPLE_CONTENT') },
    { name: 'pista.mp3', mime: 'audio/mpeg', bytes: Buffer.from('MP3_SAMPLE_CONTENT') },
    { name: 'nota_voz.wav', mime: 'audio/wav', bytes: Buffer.from('WAV_SAMPLE_CONTENT') },
    { name: 'clip.mp4', mime: 'video/mp4', bytes: Buffer.from('MP4_SAMPLE_CONTENT') },
    { name: 'informe_año_ñandú.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1.4\nClonDrive\n') },
    {
      name: 'especificacion.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: Buffer.from('DOCX_SAMPLE_CONTENT'),
    },
    {
      name: 'presentacion.pptx',
      mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      bytes: Buffer.from('PPTX_SAMPLE_CONTENT'),
    },
  ];

  const uploaded = [];
  for (const sample of samples) {
    const res = await uploadFile(tokens.alice, { ...sample, folderId: subFolderId });
    assert.equal(res.status, 202, `Error subiendo ${sample.name}`);
    assert.equal(res.data.status, 'pending');
    const readyFile = await waitForReady(tokens.alice, res.data.id);
    uploaded.push({ ...sample, id: readyFile.id });
    console.log(`  - ${sample.name} (${sample.mime}) -> ready (id=${readyFile.id})`);
  }

  step('5. Descarga individual y verificación byte a byte + Content-Disposition UTF-8');
  for (const item of uploaded) {
    const dl = await downloadBytes(tokens.alice, item.id);
    assert.equal(dl.status, 200, `Falló descarga de ${item.name}`);
    assert.deepEqual(Buffer.from(dl.bytes), item.bytes, `Contenido distinto en ${item.name}`);
    if (item.name.includes('ñ')) {
      assert.match(dl.disposition, /filename\*=UTF-8''/i);
    }
  }
  console.log(`Descargados y verificados ${uploaded.length} archivos de todos los tipos.`);

  step('6. Cancelación de carga en cola');
  const largeBuffer = Buffer.alloc(1024 * 1024, 65);
  const batch = await Promise.all([
    uploadFile(tokens.alice, { name: 'cola_1.mp4', mime: 'video/mp4', bytes: largeBuffer }),
    uploadFile(tokens.alice, { name: 'cola_2.mp4', mime: 'video/mp4', bytes: largeBuffer }),
    uploadFile(tokens.alice, { name: 'cola_3.mp4', mime: 'video/mp4', bytes: largeBuffer }),
  ]);
  for (const r of batch) assert.equal(r.status, 202);
  let cancelledAny = false;
  for (const r of [...batch].reverse()) {
    const cancelRes = await request(`/files/${r.data.id}/cancel`, {
      method: 'POST',
      token: tokens.alice,
    });
    if (cancelRes.status === 200) {
      assert.equal(cancelRes.data.status, 'cancelled');
      const rootNow = await request('/folders/root/contents', { token: tokens.alice });
      assert.equal(rootNow.data.files.some((f) => f.id === r.data.id), false);
      cancelledAny = true;
      console.log(`Archivo ${r.data.id} cancelado correctamente mientras estaba en cola.`);
      break;
    }
    assert.equal(cancelRes.status, 409);
  }
  if (!cancelledAny) {
    console.log('Nota: el worker procesó el lote antes de llamar /cancel (recibió 409 esperado).');
  }

  step('7. Aislamiento multiusuario y permisos (Lector vs Editor) en archivo y carpeta');
  const bobRoot = await request('/folders/root/contents', { token: tokens.bob });
  assert.equal(bobRoot.status, 200);
  assert.equal(bobRoot.data.folders.length, 0);
  assert.equal(bobRoot.data.files.length, 0);

  const bobDenied = await request(`/folders/${projectId}/contents`, { token: tokens.bob });
  assert.equal(bobDenied.status, 403);

  // Compartir archivo individual: bob=read, carol=edit
  const soloFile = await uploadFile(tokens.alice, {
    name: 'contrato.pdf',
    mime: 'application/pdf',
    bytes: Buffer.from('CONTRATO_PDF'),
  });
  assert.equal(soloFile.status, 202);
  await waitForReady(tokens.alice, soloFile.data.id);

  const shareFileBob = await request('/shares', {
    method: 'POST',
    token: tokens.alice,
    json: { resourceType: 'file', resourceId: soloFile.data.id, username: USERS.bob, role: 'read' },
  });
  assert.equal(shareFileBob.status, 201);

  const shareFileCarol = await request('/shares', {
    method: 'POST',
    token: tokens.alice,
    json: { resourceType: 'file', resourceId: soloFile.data.id, username: USERS.carol, role: 'edit' },
  });
  assert.equal(shareFileCarol.status, 201);

  // Errores de validación al compartir
  const shareMissingUser = await request('/shares', {
    method: 'POST',
    token: tokens.alice,
    json: { resourceType: 'file', resourceId: soloFile.data.id, username: 'no_existe_xyz', role: 'read' },
  });
  assert.equal(shareMissingUser.status, 404);

  const shareSelf = await request('/shares', {
    method: 'POST',
    token: tokens.alice,
    json: { resourceType: 'file', resourceId: soloFile.data.id, username: USERS.alice, role: 'read' },
  });
  assert.equal(shareSelf.status, 400);

  // Bob (read) ve y descarga, pero no renombra ni elimina ni comparte
  const bobShared = await request('/shares/with-me', { token: tokens.bob });
  assert.equal(bobShared.status, 200);
  assert.ok(bobShared.data.files.some((f) => f.id === soloFile.data.id && f.role === 'read'));
  assert.equal((await downloadBytes(tokens.bob, soloFile.data.id)).status, 200);
  assert.equal(
    (await request(`/files/${soloFile.data.id}`, { method: 'PATCH', token: tokens.bob, json: { name: 'x.pdf' } }))
      .status,
    403
  );
  assert.equal((await request(`/files/${soloFile.data.id}`, { method: 'DELETE', token: tokens.bob })).status, 403);
  assert.equal(
    (
      await request('/shares', {
        method: 'POST',
        token: tokens.bob,
        json: { resourceType: 'file', resourceId: soloFile.data.id, username: USERS.carol, role: 'read' },
      })
    ).status,
    403
  );

  // Carol (edit) sí puede renombrar, pero no compartir
  const carolRenameFile = await request(`/files/${soloFile.data.id}`, {
    method: 'PATCH',
    token: tokens.carol,
    json: { name: 'contrato_editado.pdf' },
  });
  assert.equal(carolRenameFile.status, 200);
  assert.equal(carolRenameFile.data.file.name, 'contrato_editado.pdf');

  // Compartir carpeta con herencia: bob=read en Multimedia, carol=edit en Proyecto Demo
  const shareFolderBob = await request('/shares', {
    method: 'POST',
    token: tokens.alice,
    json: { resourceType: 'folder', resourceId: subFolderId, username: USERS.bob, role: 'read' },
  });
  assert.equal(shareFolderBob.status, 201);

  const shareFolderCarol = await request('/shares', {
    method: 'POST',
    token: tokens.alice,
    json: { resourceType: 'folder', resourceId: projectId, username: USERS.carol, role: 'edit' },
  });
  assert.equal(shareFolderCarol.status, 201);

  // Bob entra a Multimedia (ve su nombre en path, sin filtrar carpeta padre privada) y descarga un hijo
  const bobSub = await request(`/folders/${subFolderId}/contents`, { token: tokens.bob });
  assert.equal(bobSub.status, 200);
  assert.equal(bobSub.data.role, 'read');
  assert.deepEqual(
    bobSub.data.path.map((p) => p.name),
    ['Multimedia']
  );
  assert.equal((await downloadBytes(tokens.bob, uploaded[0].id)).status, 200);
  assert.equal(
    (await request(`/folders/${subFolderId}`, { method: 'PATCH', token: tokens.bob, json: { name: 'Hack' } })).status,
    403
  );

  // Carol (edit en carpeta padre) hereda permiso edit en subcarpeta y archivos descendientes
  const carolSub = await request(`/folders/${subFolderId}/contents`, { token: tokens.carol });
  assert.equal(carolSub.status, 200);
  assert.equal(carolSub.data.role, 'edit');

  const carolRenameSub = await request(`/folders/${subFolderId}`, {
    method: 'PATCH',
    token: tokens.carol,
    json: { name: 'Multimedia Editada' },
  });
  assert.equal(carolRenameSub.status, 200);

  const carolDeleteChild = await request(`/files/${uploaded[0].id}`, {
    method: 'DELETE',
    token: tokens.carol,
  });
  assert.equal(carolDeleteChild.status, 204);

  // Revocar permiso de Bob y confirmar que pierde acceso (403)
  const revokeBob = await request(`/shares/${shareFolderBob.data.share.id}`, {
    method: 'DELETE',
    token: tokens.alice,
  });
  assert.equal(revokeBob.status, 204);
  assert.equal((await request(`/folders/${subFolderId}/contents`, { token: tokens.bob })).status, 403);

  step('8. Verificar que errores 403/404 no invalidan la sesión (solo 401)');
  assert.equal((await request('/auth/me', { token: tokens.bob })).status, 200);
  assert.equal((await request('/auth/me', { token: tokens.carol })).status, 200);
  assert.equal((await request('/auth/me', { token: `${tokens.alice}tampered` })).status, 401);

  console.log('\nPRUEBA COMPLETA CON 3 USUARIOS Y TODOS LOS TIPOS DE ARCHIVO: EXITOSA');
}

main().catch((err) => {
  console.error('\nERROR EN LA PRUEBA:', err);
  process.exit(1);
});
