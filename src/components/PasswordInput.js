// src/components/PasswordInput.js
import React, { useState } from 'react';
import {
  View,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Text
} from 'react-native';

export default function PasswordInput({
  value,
  onChangeText,
  placeholder = "Password"
}) {
  const [secure, setSecure] = useState(true);

  return (
    <View style={styles.container}>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#999"
        secureTextEntry={secure}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="password"
      />

      <TouchableOpacity
        onPress={() => setSecure(!secure)}
        style={styles.toggle}
      >
        <Text style={styles.toggleText}>
          {secure ? 'Show' : 'Hide'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 48,
  },
  input: {
    flex: 1,
    fontSize: 16,
    color: '#000', // 👈 add this
  },
  toggle: {
    paddingHorizontal: 8,
  },
  toggleText: {
    color: '#007AFF',
    fontWeight: '600',
  },
});