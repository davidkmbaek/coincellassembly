/**
 * 셀 치수(단위 mm). 실측값이 나오면 이 파일의 숫자만 바꾸면 된다.
 * 현재 값은 CR2032 규격(지름 20, 높이 3.2)과 부품 사진에서 추정한 임시값이다.
 */
export const SPEC = {
  shellThickness: 0.25, // 케이스와 캡의 판 두께
  can: { radius: 10, wallTop: 3.1 },
  cathode: { radius: 7, foil: 0.02, coating: 0.08 },
  separator: { radius: 9.5, thickness: 0.3 },
  // 바깥벽과 낮은 안쪽 벽 사이의 홈에 캡 가장자리가 앉는다. innerRatio는 바깥벽에 대한 안쪽 벽의 높이.
  gasket: { innerRadius: 8, outerRadius: 9.7, wall: 0.4, innerWall: 0.4, innerRatio: 1 / 3, lip: 0.3, wallTop: 2.44 },
  anode: { radius: 7.5, thickness: 0.225 },
  spacer: { radius: 7.75, thickness: 0.5 },
  spring: { innerRadius: 5.3, outerRadius: 7.25, thickness: 0.25, waves: 3 },
  cap: { flangeRadius: 9.15, topRadius: 8.5, shoulderY: 1.6 },
  cellHeight: 3.2,
  // 크림핑: 이 높이부터 케이스 벽이 안쪽으로 말린다.
  crimp: { startY: 1.7, centerRadius: 9.075, angleDeg: 100 },
};

/** 아래에서부터 쌓은 각 층의 바닥 높이 */
const s = SPEC;
const cathodeY = s.shellThickness;
const separatorY = cathodeY + s.cathode.foil + s.cathode.coating;
const gasketY = separatorY + s.separator.thickness;
const spacerY = gasketY + s.anode.thickness;
const springY = spacerY + s.spacer.thickness;

export const LAYER = {
  cathode: cathodeY,
  separator: separatorY,
  gasket: gasketY,
  anode: gasketY,
  spacer: spacerY,
  spring: springY,
  springTop: s.cellHeight - s.shellThickness,
  capRim: gasketY + s.gasket.lip,
};
