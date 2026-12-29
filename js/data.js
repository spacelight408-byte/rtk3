/* 삼국지 III 리메이크 — 원작 고증 데이터 (194년 군웅할거)
 * 도시 16, 장수 90+, 세력 12, 플레이 가능 군주 5
 * 전역(window.RTK / module.exports)
 */
(function (root) {
  'use strict';

  const MAP_W = 1000, MAP_H = 750;

  const FACTIONS = {
    caocao:     { id: 'caocao', name: '조조', hanja: '曹操', color: '#3b78d8', ruler: 'caocao', playable: true,
                  desc: '천시를 쥔 간웅. 순욱·하후돈을 거느리고 중원의 패권을 노린다.' },
    liubei:     { id: 'liubei', name: '유비', hanja: '劉備', color: '#2fa66a', ruler: 'liubei', playable: true,
                  desc: '인의의 한실 종친. 관우·장비·조운 삼형제가 함께한다.' },
    sunce:      { id: 'sunce', name: '손책', hanja: '孫策', color: '#e0503c', ruler: 'sunce', playable: true,
                  desc: '강동의 어린 호랑이. 주유와 함께 강남을 통일하라.' },
    lvbu:       { id: 'lvbu', name: '여포', hanja: '呂布', color: '#9a55d6', ruler: 'lvbu', playable: true,
                  desc: '천하무쌍의 무신. 장료·고순을 거느린 최강의 창.' },
    yuanshao:   { id: 'yuanshao', name: '원소', hanja: '袁紹', color: '#e3aa33', ruler: 'yuanshao', playable: true,
                  desc: '사세충공의 명문. 막대한 병력과 인재로 하북의 패자.' },
    gongsunzan: { id: 'gongsunzan', name: '공손찬', hanja: '公孫瓚', color: '#4fb3b8', ruler: 'gongsunzan', playable: false },
    yuanshu:    { id: 'yuanshu', name: '원술', hanja: '袁術', color: '#d05f9a', ruler: 'yuanshu', playable: false },
    lique:      { id: 'lique', name: '이각', hanja: '李傕', color: '#7a5a45', ruler: 'lijue', playable: false },
    zhangxiu:   { id: 'zhangxiu', name: '장수', hanja: '張繡', color: '#8ba1ad', ruler: 'zhangxiu', playable: false },
    liubiao:    { id: 'liubiao', name: '유표', hanja: '劉表', color: '#1fa898', ruler: 'liubiao', playable: false },
    zhanglu:    { id: 'zhanglu', name: '장로', hanja: '張魯', color: '#a3a832', ruler: 'zhanglu', playable: false },
    liuzhang:   { id: 'liuzhang', name: '유장', hanja: '劉璋', color: '#b98a9e', ruler: 'liuzhang', playable: false },
    neutral:    { id: 'neutral', name: '재야', hanja: '在野', color: '#8b8170', ruler: null, playable: false }
  };

  const PLAYABLE = ['caocao', 'liubei', 'sunce', 'lvbu', 'yuanshao'];

  // 도시 (x,y: 1000x750 지도 좌표계)
  const CITIES_DEF = [
    { id: 'beiping',   name: '북평', hanja: '北平', x: 790, y: 185, owner: 'gongsunzan', pop: 220, land: 42, irrig: 35, commerce: 40, dike: 35, defense: 52, order: 62, troops: 11000, train: 58, morale: 70, gold: 2100, food: 8000 },
    { id: 'ye',        name: '업',   hanja: '鄴',   x: 688, y: 330, owner: 'yuanshao',   pop: 420, land: 62, irrig: 55, commerce: 62, dike: 55, defense: 64, order: 70, troops: 16000, train: 62, morale: 75, gold: 3800, food: 13000 },
    { id: 'pingyuan',  name: '평원', hanja: '平原', x: 772, y: 352, owner: 'yuanshao',   pop: 280, land: 50, irrig: 45, commerce: 48, dike: 40, defense: 46, order: 64, troops: 9000,  train: 55, morale: 68, gold: 2400, food: 9000 },
    { id: 'puyang',    name: '복양', hanja: '濮陽', x: 728, y: 408, owner: 'lvbu',       pop: 300, land: 52, irrig: 42, commerce: 50, dike: 42, defense: 55, order: 50, troops: 12000, train: 60, morale: 72, gold: 2600, food: 8500 },
    { id: 'xuchang',   name: '허창', hanja: '許昌', x: 680, y: 462, owner: 'caocao',     pop: 380, land: 58, irrig: 52, commerce: 58, dike: 48, defense: 58, order: 68, troops: 14000, train: 66, morale: 78, gold: 3200, food: 11000 },
    { id: 'xiapi',     name: '하비', hanja: '下邳', x: 824, y: 468, owner: 'liubei',     pop: 260, land: 48, irrig: 44, commerce: 50, dike: 44, defense: 50, order: 68, troops: 10500, train: 60, morale: 74, gold: 2400, food: 9000 },
    { id: 'shouchun',  name: '수춘', hanja: '壽春', x: 790, y: 520, owner: 'yuanshu',    pop: 340, land: 55, irrig: 52, commerce: 56, dike: 50, defense: 54, order: 58, troops: 13000, train: 55, morale: 68, gold: 3100, food: 10500 },
    { id: 'jianye',    name: '건업', hanja: '建業', x: 822, y: 568, owner: 'sunce',      pop: 330, land: 52, irrig: 56, commerce: 60, dike: 54, defense: 55, order: 66, troops: 11500, train: 62, morale: 76, gold: 2900, food: 9800 },
    { id: 'kuaiji',    name: '회계', hanja: '會稽', x: 868, y: 630, owner: 'sunce',      pop: 290, land: 50, irrig: 55, commerce: 54, dike: 50, defense: 48, order: 64, troops: 9000,  train: 56, morale: 70, gold: 2300, food: 8600 },
    { id: 'luoyang',   name: '낙양', hanja: '洛陽', x: 625, y: 422, owner: 'neutral',    pop: 250, land: 44, irrig: 40, commerce: 44, dike: 38, defense: 42, order: 40, troops: 3000,  train: 35, morale: 45, gold: 1200, food: 4200 },
    { id: 'changan',   name: '장안', hanja: '長安', x: 520, y: 428, owner: 'lique',      pop: 280, land: 46, irrig: 40, commerce: 45, dike: 36, defense: 52, order: 45, troops: 10000, train: 50, morale: 62, gold: 2200, food: 7500 },
    { id: 'wan',       name: '완',   hanja: '宛',   x: 628, y: 496, owner: 'zhangxiu',   pop: 230, land: 45, irrig: 42, commerce: 44, dike: 40, defense: 48, order: 58, troops: 8000,  train: 54, morale: 68, gold: 1900, food: 6800 },
    { id: 'xiangyang', name: '양양', hanja: '襄陽', x: 648, y: 546, owner: 'liubiao',    pop: 360, land: 56, irrig: 58, commerce: 58, dike: 56, defense: 60, order: 70, troops: 12000, train: 58, morale: 72, gold: 3000, food: 10500 },
    { id: 'jiangling', name: '강릉', hanja: '江陵', x: 640, y: 600, owner: 'liubiao',    pop: 300, land: 54, irrig: 60, commerce: 52, dike: 58, defense: 54, order: 66, troops: 9500,  train: 55, morale: 70, gold: 2500, food: 9500 },
    { id: 'hanzhong',  name: '한중', hanja: '漢中', x: 498, y: 500, owner: 'zhanglu',    pop: 240, land: 46, irrig: 44, commerce: 42, dike: 42, defense: 56, order: 62, troops: 8500,  train: 56, morale: 70, gold: 2000, food: 7200 },
    { id: 'chengdu',   name: '성도', hanja: '成都', x: 388, y: 560, owner: 'liuzhang',   pop: 440, land: 62, irrig: 62, commerce: 60, dike: 58, defense: 58, order: 70, troops: 13000, train: 52, morale: 68, gold: 3400, food: 13000 }
  ];

  // 인접 도로/수로 (양방향 자동)
  const ADJ_DEF = {
    beiping:   [['ye', 'land'], ['pingyuan', 'land']],
    ye:        [['beiping', 'land'], ['pingyuan', 'land'], ['puyang', 'land'], ['luoyang', 'land'], ['xuchang', 'land']],
    pingyuan:  [['beiping', 'land'], ['ye', 'land'], ['puyang', 'land'], ['xiapi', 'land']],
    puyang:    [['ye', 'land'], ['pingyuan', 'land'], ['xuchang', 'land'], ['luoyang', 'land'], ['xiapi', 'land']],
    xuchang:   [['puyang', 'land'], ['ye', 'land'], ['luoyang', 'land'], ['wan', 'land'], ['shouchun', 'land'], ['xiapi', 'land']],
    xiapi:     [['pingyuan', 'land'], ['puyang', 'land'], ['xuchang', 'land'], ['shouchun', 'land'], ['jianye', 'land']],
    shouchun:  [['xuchang', 'land'], ['xiapi', 'land'], ['jianye', 'land'], ['luoyang', 'land'], ['wan', 'land']],
    jianye:    [['xiapi', 'land'], ['shouchun', 'land'], ['kuaiji', 'land'], ['jiangling', 'water'], ['xiangyang', 'water']],
    kuaiji:    [['jianye', 'land']],
    luoyang:   [['ye', 'land'], ['puyang', 'land'], ['xuchang', 'land'], ['changan', 'land'], ['wan', 'land'], ['shouchun', 'land']],
    changan:   [['luoyang', 'land'], ['wan', 'land'], ['hanzhong', 'land']],
    wan:       [['luoyang', 'land'], ['changan', 'land'], ['xuchang', 'land'], ['xiangyang', 'land'], ['hanzhong', 'land'], ['shouchun', 'land']],
    xiangyang: [['wan', 'land'], ['jiangling', 'land'], ['jianye', 'water']],
    jiangling: [['xiangyang', 'land'], ['chengdu', 'water'], ['jianye', 'water']],
    hanzhong:  [['changan', 'land'], ['wan', 'land'], ['chengdu', 'land']],
    chengdu:   [['hanzhong', 'land'], ['jiangling', 'water']]
  };

  // 장수: [id, 이름, 한자, 세력, 도시, 신분, 병과, 초상화키, 육지, 수지, 무력, 지력, 정치, 매력, 충성도, 생년]
  const GEN_DEF = [
    // 조조 (허창)
    ['caocao','조조','曹操','caocao','xuchang','군주','기병','caocao',96,78,72,91,94,96,100,155],
    ['xiahoudun','하후돈','夏侯惇','caocao','xuchang','장군','기병','xiahoudun',89,80,90,60,70,80,88,157],
    ['xiahouyuan','하후연','夏侯淵','caocao','xuchang','장군','궁병','xiahouyuan',90,75,91,55,60,70,85,160],
    ['caoren','조인','曹仁','caocao','xuchang','장군','보병',null,92,82,88,65,70,78,88,168],
    ['xunyu','순욱','荀彧','caocao','xuchang','군사','궁병','xunyu',60,50,14,95,96,90,90,163],
    ['xunyou','순유','荀攸','caocao','xuchang','군사','노병',null,55,50,20,93,80,78,86,157],
    ['dianwei','전위','典韋','caocao','xuchang','무관','보병','dianwei',70,55,96,25,20,50,92,160],
    ['xuchu','허저','許褚','caocao','xuchang','무관','보병','xuchu',75,55,98,22,18,48,90,170],
    ['yujin','우금','于禁','caocao','xuchang','장군','노병',null,87,78,78,65,70,68,80,159],
    ['yuejin','악진','樂進','caocao','xuchang','장군','보병',null,85,70,88,50,45,55,82,160],
    ['chengyu','정욱','程昱','caocao','xuchang','문관','궁병',null,55,50,40,80,85,78,84,141],
    ['caochun','조순','曹純','caocao','xuchang','장군','기병',null,84,72,82,55,55,62,84,170],
    // 유비 (하비)
    ['liubei','유비','劉備','liubei','xiapi','군주','기병','liubei',78,70,73,75,82,99,100,161],
    ['guanyu','관우','關羽','liubei','xiapi','장군','기병','guanyu',95,91,97,75,60,95,98,160],
    ['zhangfei','장비','張飛','liubei','xiapi','장군','보병','zhangfei',88,78,98,30,25,55,96,167],
    ['zhaoyun','조운','趙雲','liubei','xiapi','장군','기병','zhaoyun',95,85,96,80,70,92,90,168],
    ['jianyong','간옹','簡雍','liubei','xiapi','문관','궁병',null,45,40,35,70,75,80,86,162],
    ['sunqian','손건','孫乾','liubei','xiapi','문관','궁병',null,45,40,30,72,78,78,84,163],
    ['mizhu','미축','糜竺','liubei','xiapi','문관','보병',null,40,35,25,70,82,80,88,165],
    ['chendao','진도','陳到','liubei','xiapi','장군','보병',null,82,78,80,65,60,75,84,170],
    ['liaohua','요화','廖化','liubei','xiapi','장군','보병',null,80,75,78,55,50,65,82,170],
    // 손책 (건업, 회계)
    ['sunce','손책','孫策','sunce','jianye','군주','기병','sunce',92,88,92,69,70,90,100,175],
    ['zhouyu','주유','周瑜','sunce','jianye','군사','수군','zhouyu',90,96,70,96,86,93,94,175],
    ['taishici','태사자','太史慈','sunce','jianye','장군','궁병','taishici',90,85,95,68,55,80,86,166],
    ['chengpu','정보','程普','sunce','jianye','장군','보병',null,86,88,84,55,55,65,88,148],
    ['huanggai','황개','黃蓋','sunce','jianye','장군','수군',null,80,85,85,60,60,68,90,145],
    ['lvmeng','여몽','呂蒙','sunce','jianye','장군','수군',null,88,92,82,88,78,80,84,178],
    ['zhangzhao','장소','張昭','sunce','jianye','문관','궁병',null,45,40,30,88,93,82,86,156],
    ['handang','한당','韓當','sunce','kuaiji','장군','궁병',null,82,85,82,50,50,60,86,155],
    ['zhoutai','주태','周泰','sunce','kuaiji','장군','수군',null,85,88,90,45,40,55,90,165],
    // 여포 (복양)
    ['lvbu','여포','呂布','lvbu','puyang','군주','기병','lvbu',87,70,100,26,13,33,100,161],
    ['zhangliao','장료','張遼','lvbu','puyang','장군','기병','zhangliao',95,82,93,78,65,85,72,169],
    ['gaoshun','고순','高順','lvbu','puyang','장군','기병',null,90,75,88,60,55,60,90,163],
    ['chengong','진궁','陳宮','lvbu','puyang','군사','궁병',null,60,55,45,90,80,78,68,155],
    ['zangba','장패','臧霸','lvbu','puyang','장군','보병',null,85,78,86,50,45,58,74,165],
    ['weixu','위속','魏續','lvbu','puyang','장군','기병',null,70,60,72,35,30,42,55,165],
    ['houcheng','후성','侯成','lvbu','puyang','장군','기병',null,68,60,70,30,30,40,52,165],
    // 원소 (업, 평원)
    ['yuanshao','원소','袁紹','yuanshao','ye','군주','기병','yuanshao',88,72,75,70,73,89,100,154],
    ['yanliang','안량','顏良','yuanshao','ye','장군','기병','yanliang',88,72,95,40,35,60,86,160],
    ['wenchou','문추','文醜','yuanshao','ye','장군','기병','wenchou',87,70,96,35,30,55,84,160],
    ['zhanghe','장합','張郃','yuanshao','ye','장군','기병',null,92,80,88,78,65,80,76,167],
    ['tianfeng','전풍','田豐','yuanshao','ye','군사','노병',null,55,50,35,90,85,70,82,149],
    ['jushou','저수','沮授','yuanshao','ye','군사','궁병',null,60,55,40,92,88,78,84,152],
    ['fengji','봉기','逢紀','yuanshao','ye','문관','궁병',null,40,35,25,80,70,65,70,155],
    ['guotu','곽도','郭圖','yuanshao','pingyuan','문관','궁병',null,35,35,20,78,70,60,68,155],
    ['shenpei','심배','審配','yuanshao','ye','문관','노병',null,60,55,65,79,82,72,82,155],
    ['xuyou','허유','許攸','yuanshao','ye','군사','궁병',null,40,40,25,88,70,60,55,155],
    ['gaolan','고람','高覽','yuanshao','pingyuan','장군','보병',null,85,70,84,60,50,62,78,165],
    ['yuandan','원담','袁譚','yuanshao','pingyuan','장군','기병',null,76,65,78,58,55,64,80,173],
    ['yuanshang','원상','袁尙','yuanshao','pingyuan','장군','기병',null,78,66,80,64,60,72,84,177],
    // 공손찬 (북평)
    ['gongsunzan','공손찬','公孫瓚','gongsunzan','beiping','군주','기병',null,85,70,85,60,60,72,100,150],
    ['yanmeng','엄강','嚴綱','gongsunzan','beiping','장군','기병',null,80,65,82,45,40,55,84,160],
    ['shanjing','단경','單經','gongsunzan','beiping','장군','보병',null,75,60,78,40,35,50,80,160],
    ['tiankai','전해','田楷','gongsunzan','beiping','장군','보병',null,78,62,79,50,48,58,82,160],
    // 원술 (수춘)
    ['yuanshu','원술','袁術','yuanshu','shouchun','군주','보병',null,60,55,50,55,60,55,100,155],
    ['jiling','기령','紀靈','yuanshu','shouchun','장군','보병',null,80,70,86,50,45,55,84,160],
    ['zhangxun','장훈','張勳','yuanshu','shouchun','장군','기병',null,75,68,80,42,40,48,80,160],
    ['yangfeng','양봉','楊奉','yuanshu','shouchun','장군','기병',null,80,65,84,45,40,50,70,155],
    ['yanxiang','염상','閻象','yuanshu','shouchun','문관','궁병',null,35,30,20,76,72,66,78,158],
    // 이각 (장안)
    ['lijue','이각','李傕','lique','changan','군주','기병',null,78,60,85,50,45,50,100,160],
    ['guosi','곽사','郭汜','lique','changan','장군','기병',null,76,58,84,42,38,45,82,160],
    ['fanchou','번조','樊稠','lique','changan','장군','보병',null,75,58,82,40,35,44,80,160],
    ['zhangji','장제','張濟','lique','changan','장군','기병',null,80,70,80,60,55,62,78,155],
    ['jiaxu','가후','賈詡','lique','changan','군사','노병',null,65,60,30,97,88,80,60,147],
    // 장수 (완)
    ['zhangxiu','장수','張繡','zhangxiu','wan','군주','기병',null,85,75,86,58,55,68,100,165],
    ['hcheer','호거아','胡車兒','zhangxiu','wan','무관','보병',null,72,60,88,25,20,45,86,165],
    // 유표 (양양, 강릉)
    ['liubiao','유표','劉表','liubiao','xiangyang','군주','궁병',null,70,60,45,78,84,92,100,142],
    ['kuaiyue','괴월','蒯越','liubiao','xiangyang','군사','궁병',null,45,45,25,85,86,76,86,155],
    ['caimao','채모','蔡瑁','liubiao','jiangling','장군','수군',null,70,85,72,48,50,55,78,155],
    ['wenpin','문빙','文聘','liubiao','xiangyang','장군','보병',null,85,80,82,62,60,72,86,160],
    ['huangzhong','황충','黃忠','liubiao','xiangyang','장군','노병','huangzhong',86,78,93,62,50,70,86,148],
    ['huangzu','황조','黃祖','liubiao','jiangling','장군','수군',null,75,80,78,45,45,50,80,150],
    ['hansong','한숭','韓嵩','liubiao','xiangyang','문관','궁병',null,40,35,25,78,80,70,82,155],
    // 장로 (한중)
    ['zhanglu','장로','張魯','zhanglu','hanzhong','군주','궁병',null,65,55,50,70,80,75,100,150],
    ['yangren','양임','楊任','zhanglu','hanzhong','장군','보병',null,78,68,80,50,48,55,86,160],
    ['yangbai','양백','楊柏','zhanglu','hanzhong','장군','보병',null,75,65,78,45,42,50,82,160],
    ['yanpu','염포','閻圃','zhanglu','hanzhong','문관','궁병',null,40,35,25,80,82,70,84,155],
    // 유장 (성도)
    ['liuzhang','유장','劉璋','liuzhang','chengdu','군주','보병',null,50,50,30,70,82,80,100,162],
    ['zhangren','장임','張任','liuzhang','chengdu','장군','노병',null,85,75,85,80,65,75,90,165],
    ['yanyan','엄안','嚴顏','liuzhang','chengdu','장군','보병',null,82,78,84,55,50,65,88,148],
    ['huangquan','황권','黃權','liuzhang','chengdu','문관','궁병',null,50,45,35,88,85,78,82,165],
    ['liyan','이엄','李嚴','liuzhang','chengdu','문관','노병',null,65,60,78,82,82,70,76,165],
    ['wuyi','오의','吳懿','liuzhang','chengdu','장군','보병',null,75,65,76,55,55,62,82,160],
    ['leitong','뇌동','雷銅','liuzhang','chengdu','장군','보병',null,72,62,75,40,38,48,80,165],
    // 재야 (수색으로 발견)
    ['mateng','마등','馬騰',null,'changan','장군','기병',null,86,68,88,55,60,75,45,151],
    ['machao','마초','馬超',null,'changan','장군','기병','machao',92,78,97,58,50,82,45,176],
    ['pangde','방덕','龐德',null,'changan','장군','기병',null,88,72,93,62,55,70,45,170],
    ['xushu','서서','徐庶',null,'wan','군사','궁병',null,70,60,65,93,80,82,45,165],
    ['ganning','감녕','甘寧',null,'jiangling','장군','수군',null,88,96,92,70,50,75,45,175],
    ['chenqun','진군','陳群',null,'xuchang','문관','궁병',null,40,35,25,86,92,80,45,167],
    ['kongrong','공융','孔融',null,'pingyuan','문관','궁병',null,35,30,20,88,85,90,45,153],
    ['wuanguo','무안국','武安國',null,'pingyuan','장군','보병',null,76,60,80,40,35,50,45,160]
  ];

  // 도시별 태수
  const GOVERNOR_DEF = {
    beiping: 'gongsunzan', ye: 'yuanshao', pingyuan: 'yuandan', puyang: 'lvbu',
    xuchang: 'caocao', xiapi: 'liubei', shouchun: 'yuanshu', jianye: 'sunce',
    kuaiji: 'handang', luoyang: null, changan: 'lijue', wan: 'zhangxiu',
    xiangyang: 'liubiao', jiangling: 'huangzu', hanzhong: 'zhanglu', chengdu: 'liuzhang'
  };

  const UNIT_TYPES = {
    '보병': { id: '보병', glyph: '步', move: 4, range: 1, atk: 1.0,  desc: '기본 보병. 숲·산 지형에 강하고 궁병·노병에게 유리 (+25%).' },
    '기병': { id: '기병', glyph: '騎', move: 6, range: 1, atk: 1.05, desc: '이동력 6의 돌격대. 보병에게 유리 (+25%), 노병에 약함.' },
    '궁병': { id: '궁병', glyph: '弓', move: 4, range: 2, atk: 0.92, desc: '사거리 2의 원거리 병과. 기병에게 유리 (+25%).' },
    '노병': { id: '노병', glyph: '弩', move: 3, range: 3, atk: 0.98, desc: '사거리 3의 쇠뇌병. 기병에게 매우 강함 (+35%), 근접에 약함.' },
    '수군': { id: '수군', glyph: '水', move: 5, range: 1, atk: 0.95, desc: '강을 건널 수 있는 유일한 병과. 강·다리 위에서 강함 (+30%).' }
  };

  const ROLE_COLORS = { '군주': '#e3aa33', '장군': '#e0503c', '군사': '#58a6d8', '문관': '#4fbf8f', '무관': '#c98a4a' };

  const PORTRAITS = ['caocao','liubei','sunce','lvbu','yuanshao','guanyu','zhangfei','zhouyu','zhaoyun','xunyu','xiahoudun','xiahouyuan','xuchu','zhangliao','dianwei','machao','huangzhong','taishici','yanliang','wenchou'];

  // ---- 빌더 ----
  function buildCityTemplates() {
    const cities = {};
    for (const c of CITIES_DEF) {
      cities[c.id] = Object.assign({}, c, { adj: {}, governorId: GOVERNOR_DEF[c.id] || null, generals: [] });
    }
    for (const id in ADJ_DEF) {
      for (const [nb, type] of ADJ_DEF[id]) {
        cities[id].adj[nb] = type;
        if (!cities[nb].adj[id]) cities[nb].adj[id] = type;
        else if (type === 'water') cities[nb].adj[id] = 'water';
      }
    }
    return cities;
  }

  function buildGeneralTemplates() {
    const gens = {};
    for (const a of GEN_DEF) {
      const [id, name, hanja, owner, city, role, unit, portrait, land, water, war, intel, pol, cha, loyalty, birth] = a;
      gens[id] = {
        id, name, hanja, owner, cityId: city, role, unit, portrait: portrait || null,
        land, water, war, int: intel, pol, cha, loyalty, birth,
        status: owner ? 'active' : 'free', hidden: !owner, acted: false, capturedBy: null, appearCity: city
      };
      if (owner) gens[id].loyalty = loyalty;
    }
    return gens;
  }

  const DATA = {
    MAP_W, MAP_H, FACTIONS, PLAYABLE, CITIES_DEF, ADJ_DEF, GEN_DEF, GOVERNOR_DEF,
    UNIT_TYPES, ROLE_COLORS, PORTRAITS, buildCityTemplates, buildGeneralTemplates
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else { root.RTK = root.RTK || {}; root.RTK.DATA = DATA; }
})(typeof window !== 'undefined' ? window : globalThis);
