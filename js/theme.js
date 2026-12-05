/*
 * theme.js: the Everforest palette (dark, medium contrast), shared by every canvas.
 * Source: https://github.com/sainnhe/everforest. css/style.css mirrors these as custom properties.
 */
(function () {
  'use strict';

  const Ygg = (window.Ygg = window.Ygg || {});

  Ygg.theme = {
    bgDim: '#232A2E',
    bg0: '#2D353B',
    bg1: '#343F44',
    bg2: '#3D484D',
    bg3: '#475258',
    bg4: '#4F585E',
    bg5: '#56635F',
    bgRed: '#514045',
    bgYellow: '#4D4C43',
    bgGreen: '#425047',
    bgBlue: '#3A515D',

    fg: '#D3C6AA',
    red: '#E67E80',
    orange: '#E69875',
    yellow: '#DBBC7F',
    green: '#A7C080',
    aqua: '#83C092',
    blue: '#7FBBB3',
    purple: '#D699B6',
    grey0: '#7A8478',
    grey1: '#859289',
    grey2: '#9DA9A0',

    font: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  };
})();
