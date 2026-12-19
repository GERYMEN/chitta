/* Jest: the native player is not available off-device. */
const React = require('react');
const { View } = require('react-native');

const Video = React.forwardRef((props, ref) => {
  React.useImperativeHandle(ref, () => ({ seek: jest.fn(), resume: jest.fn(), pause: jest.fn() }));
  return React.createElement(View, { testID: 'mock-video', ...props });
});
Video.displayName = 'Video';

module.exports = Video;
module.exports.default = Video;
module.exports.__esModule = true;
