realtime.ts, fft.ts and resample.ts are copied unchanged from
claudeberg/piano-listener at commit c131762 (src/), MIT.

They are the realtime part of that package: a port of the streaming piano
transcriber of jdasam/online_amt (Kwon, Jeong & Nam, ISMIR 2020; code and
weights MIT © 2025 Dasaem Jeong). The model files (amt-step.onnx, 53.7 MB, and
amt-mel-basis.f32) are not in this repo: the app downloads them from
piano-listener's GitHub Pages site (see neuralListener.ts).

To update: copy the three files from a newer piano-listener commit, update the
commit above, and check that the model it serves still matches.
