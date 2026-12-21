import { StatusBar, StyleSheet, View } from 'react-native';

function App() {
  return (
    <>
      <StatusBar barStyle="light-content" />
      <View style={styles.container} />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#151C26',
  },
});

export default App;
