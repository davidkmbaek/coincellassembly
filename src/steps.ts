import type { PartId } from './parts';

export interface Step {
  title: string;
  text: string;
  /** 3D 없이 글로만 보여 줄 때 쓸 설명 */
  plainText?: string;
  /** 이 단계에서 움직이는 부품. 전해액과 크림핑은 별도로 연출한다. */
  part?: PartId;
  effect?: 'electrolyte' | 'crimp';
}

/** 0번은 부품 전체 보기. 순서를 바꾸려면 이 배열의 순서를 바꾼다. */
export const STEPS: Step[] = [
  {
    title: '부품 확인',
    text: '조립할 부품을 작업대에 펼쳐 놓았습니다. 드래그로 회전하고, 휠이나 두 손가락으로 확대할 수 있습니다.',
  },
  {
    title: '양극 케이스 놓기',
    text: '큰 케이스를 열린 쪽이 위로 오도록 놓습니다. 셀의 양극 단자가 됩니다.',
    part: 'can',
  },
  {
    title: '양극 넣기',
    text: '코팅면이 위를 향하도록 양극을 케이스 중앙에 놓습니다. 뒤에 올 음극과 중심이 맞아야 합니다.',
    part: 'cathode',
  },
  {
    title: '분리막 덮기',
    text: '분리막으로 양극을 완전히 덮습니다. 두 전극이 직접 닿아 단락되는 것을 막습니다.',
    part: 'separator',
  },
  {
    title: '전해액 넣기',
    text: '피펫으로 전해액을 여러 곳에 나눠 떨어뜨립니다. 방울이 번지면서 분리막 전체가 고르게 젖습니다.',
    effect: 'electrolyte',
  },
  {
    title: '가스켓 끼우기',
    text: '가스켓을 케이스 안쪽에 끼웁니다. 셀을 밀봉하고 케이스와 캡을 전기적으로 절연합니다.',
    part: 'gasket',
  },
  {
    title: '음극 올리기',
    text: '음극을 분리막 위 중앙에 올립니다. 양극과 중심을 맞추고, 코팅된 전극이라면 코팅면이 분리막을 향하게 합니다.',
    part: 'anode',
  },
  {
    title: '스페이서 올리기',
    text: '스페이서를 올려 셀 내부의 빈 공간을 채우고 전극에 압력이 고르게 가도록 합니다.',
    part: 'spacer',
  },
  {
    title: '스프링 올리기',
    text: '웨이브 스프링을 올립니다. 내부 부품을 눌러 접촉을 유지합니다.',
    part: 'spring',
  },
  {
    title: '음극 캡 덮기',
    text: '작은 케이스를 뒤집어 덮습니다. 셀의 음극 단자가 됩니다.',
    part: 'cap',
  },
  {
    title: '크림핑',
    text: '크림퍼로 눌러 케이스 가장자리를 안쪽으로 말아 넣습니다. 가스켓이 눌리면서 셀이 밀봉됩니다. 과정이 보이도록 금형은 절반만 그렸습니다.',
    plainText: '크림퍼로 눌러 케이스 가장자리를 안쪽으로 말아 넣습니다. 가스켓이 눌리면서 셀이 밀봉됩니다.',
    effect: 'crimp',
  },
];
