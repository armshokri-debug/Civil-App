// Isolates a view crash from the persistent navigation and saved workspace.
export function createViewBoundary(React) {
  const h = React.createElement;
  return class ViewBoundary extends React.Component {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch(error) {
      // The local demo has no external error-reporting service.
      console.error('CIVIL view failed', error);
    }
    reset = () => {
      this.setState({ failed: false });
      this.props.onReset();
    };
    render() {
      if (!this.state.failed) return this.props.children;
      return h('section', { className: 'content', role: 'alert' },
        h('div', { className: 'panel' },
          h('h2', null, 'نمایش این بخش ناموفق بود.'),
          h('p', { className: 'muted' }, 'اطلاعات ذخیره‌شده را تغییر ندادیم.'),
          h('button', { type: 'button', className: 'primary', onClick: this.reset }, 'بازگشت به خانه')
        )
      );
    }
  };
}
