const fs = require('node:fs');
const path = require('node:path');
const { safeStorage } = require('electron');

const FILE = 'notion-token.bin';

function tokenPath(userDataDir) {
  return path.join(userDataDir, FILE);
}

async function saveToken(userDataDir, token) {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('이 맥에서 암호화 저장을 쓸 수 없어 토큰을 저장하지 않았어요.');
  }
  fs.writeFileSync(tokenPath(userDataDir), await safeStorage.encryptStringAsync(token), { mode: 0o600 });
}

// 이전 동기 방식으로 저장한 토큰도 읽을 수 있다. 다시 암호화하라고 하면 새 형식으로 저장한다
async function loadToken(userDataDir) {
  let encrypted;
  try {
    encrypted = fs.readFileSync(tokenPath(userDataDir));
  } catch {
    return null;
  }
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted);
    if (shouldReEncrypt) await saveToken(userDataDir, result);
    return result;
  } catch {
    return null;
  }
}

function clearToken(userDataDir) {
  fs.rmSync(tokenPath(userDataDir), { force: true });
}

module.exports = { saveToken, loadToken, clearToken };
