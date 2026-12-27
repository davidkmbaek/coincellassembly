import { STEPS } from './steps';
import './style.css';

/** 3D를 쓸 수 없을 때는 조립 순서를 글로 보여 준다. */
function showTextVersion() {
  const article = document.createElement('main');
  article.id = 'text-version';
  const title = document.createElement('h1');
  title.textContent = '코인셀 조립';
  const reason = document.createElement('p');
  reason.textContent =
    '이 브라우저에서는 3D 화면을 표시할 수 없어 조립 순서를 글로 안내합니다. 3D로 보려면 브라우저 설정에서 하드웨어 가속을 켜거나 다른 브라우저로 열어 주세요.';
  const list = document.createElement('ol');
  for (const step of STEPS.slice(1)) {
    const li = document.createElement('li');
    const name = document.createElement('h2');
    name.textContent = step.title;
    const text = document.createElement('p');
    text.textContent = step.plainText ?? step.text;
    li.append(name, text);
    list.append(li);
  }
  article.append(title, reason, list);
  document.getElementById('app')!.replaceWith(article);
}

import('./main').catch((error) => {
  console.error(error);
  showTextVersion();
});
